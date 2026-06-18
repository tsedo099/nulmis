import { useEffect, useRef, useState } from "react";
import { clsx } from "clsx";
import { divIcon, point } from "leaflet";
import {
  MapContainer,
  Marker,
  TileLayer,
  Tooltip,
  useMap,
} from "react-leaflet";
import { useSearchParams } from "react-router-dom";
import { RequestStateCard } from "../feedback/RequestStateCard";
import { listFriends } from "../../lib/chatApi";
import { normalizeAppError } from "../../lib/apiClient";
import { useAuthStore } from "../../stores/authStore";
import { useLocationStore } from "../../stores/locationStore";

function MapViewportBridge({ center }) {
  const map = useMap();

  useEffect(() => {
    if (!Array.isArray(center) || center.length !== 2) return;
    map.setView(center, Math.max(map.getZoom(), 12), { animate: true });
  }, [center, map]);

  return null;
}

function formatDate(value) {
  if (!value) return "";
  return new Date(value).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

function getFriendStatus(friend, peers, incomingInvites, outgoingInvites) {
  const peer = peers.find((item) => item.peer?.id === friend.otherUserId);
  if (peer)
    return {
      label: peer.sharingActive ? "Live" : "Connected",
      tone: "live",
      inviteId: peer.id,
    };

  const incoming = incomingInvites.find(
    (item) => item.peer?.id === friend.otherUserId,
  );
  if (incoming)
    return { label: "Accept", tone: "incoming", inviteId: incoming.id };

  const outgoing = outgoingInvites.find(
    (item) => item.peer?.id === friend.otherUserId,
  );
  if (outgoing)
    return { label: "Sent", tone: "pending", inviteId: outgoing.id };

  return { label: "Invite", tone: "ready", inviteId: "" };
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getInitials(label) {
  return (
    String(label || "U")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || "")
      .join("") || "U"
  );
}

function isFiniteCoordinate(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function isValidLatLng(value) {
  return (
    Boolean(value) &&
    isFiniteCoordinate(value.lat) &&
    isFiniteCoordinate(value.lng)
  );
}

function isValidCenter(value) {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    isFiniteCoordinate(value[0]) &&
    isFiniteCoordinate(value[1])
  );
}

function createAvatarMarkerIcon({ imageUrl, label, accent, size = 22 }) {
  const safeLabel = escapeHtml(label);
  const safeImageUrl = imageUrl ? escapeHtml(imageUrl) : "";
  const initials = escapeHtml(getInitials(label));
  const shadowWidth = Math.round(size * 0.74);
  const shadowHeight = Math.max(Math.round(size * 0.18), 6);

  return divIcon({
    className: "live-avatar-marker",
    iconSize: point(size, size),
    iconAnchor: point(size / 2, size / 2),
    html: `
      <div style="position:relative;width:${size}px;height:${size}px;">
        <span style="position:absolute;left:50%;bottom:-${Math.round(size * 0.18)}px;width:${shadowWidth}px;height:${shadowHeight}px;transform:translateX(-50%);border-radius:999px;background:rgba(0,0,0,0.3);filter:blur(5px);"></span>
        <span style="display:flex;width:100%;height:100%;padding:2px;border-radius:999px;background:${accent};box-shadow:0 8px 16px -10px rgba(0,0,0,0.64);">
          <span style="display:flex;width:100%;height:100%;overflow:hidden;align-items:center;justify-content:center;border-radius:999px;border:1px solid rgba(255,255,255,0.95);background:linear-gradient(135deg,rgba(15,23,42,0.98),rgba(30,41,59,0.96));">
            ${
              safeImageUrl
                ? `<img src="${safeImageUrl}" alt="${safeLabel}" style="display:block;width:100%;height:100%;object-fit:cover;" />`
                : `<span style="font:700 ${Math.max(Math.round(size * 0.28), 9)}px/1 system-ui,sans-serif;color:#fff;letter-spacing:0.04em;">${initials}</span>`
            }
          </span>
        </span>
      </div>
    `,
  });
}

export function MapView() {
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const center = useLocationStore((s) => s.center);
  const self = useLocationStore((s) => s.self);
  const peers = useLocationStore((s) => s.peers);
  const incomingInvites = useLocationStore((s) => s.incomingInvites);
  const outgoingInvites = useLocationStore((s) => s.outgoingInvites);
  const sharingEnabled = useLocationStore((s) => s.sharingEnabled);
  const isSharing = useLocationStore((s) => s.isSharing);
  const isHydrating = useLocationStore((s) => s.isHydrating);
  const isStarting = useLocationStore((s) => s.isStarting);
  const inviteBusyId = useLocationStore((s) => s.inviteBusyId);
  const error = useLocationStore((s) => s.error);
  const lastSelfSeenAt = useLocationStore((s) => s.lastSelfSeenAt);
  const hydrateLiveState = useLocationStore((s) => s.hydrateLiveState);
  const startLiveSharing = useLocationStore((s) => s.startLiveSharing);
  const stopLiveSharing = useLocationStore((s) => s.stopLiveSharing);
  const inviteFriendToLiveShare = useLocationStore(
    (s) => s.inviteFriendToLiveShare,
  );

  const [inviteOpen, setInviteOpen] = useState(false);
  const [friendQuery, setFriendQuery] = useState("");
  const [friends, setFriends] = useState([]);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [friendsError, setFriendsError] = useState("");
  const [inviteFeedback, setInviteFeedback] = useState("");
  const deepLinkInviteIdRef = useRef(searchParams.get("invite") || "");
  const autoPromptedRef = useRef(false);

  useEffect(() => {
    void hydrateLiveState();
  }, [hydrateLiveState]);

  useEffect(() => {
    if (searchParams.get("promptShare") !== "1" || autoPromptedRef.current)
      return;
    autoPromptedRef.current = true;

    const inviteId =
      searchParams.get("invite") || deepLinkInviteIdRef.current || "";
    void startLiveSharing({ inviteId }).finally(() => {
      const next = new URLSearchParams(searchParams);
      next.delete("promptShare");
      next.delete("invite");
      setSearchParams(next, { replace: true });
    });
  }, [searchParams, setSearchParams, startLiveSharing]);

  async function loadFriends() {
    setFriendsLoading(true);
    setFriendsError("");
    try {
      const payload = await listFriends();
      setFriends(payload.friends || []);
    } catch (err) {
      const normalized = normalizeAppError(err, "Could not load your friends.");
      setFriendsError(normalized.message);
    } finally {
      setFriendsLoading(false);
    }
  }

  function handleToggleInvite() {
    const nextOpen = !inviteOpen;
    setInviteOpen(nextOpen);
    setInviteFeedback("");
    if (nextOpen && friends.length === 0 && !friendsLoading) {
      void loadFriends();
    }
  }

  async function handleInvite(friend) {
    const status = getFriendStatus(
      friend,
      peers,
      incomingInvites,
      outgoingInvites,
    );
    if (status.tone === "incoming") {
      const result = await startLiveSharing({ inviteId: status.inviteId });
      if (result?.ok) {
        setInviteFeedback(
          `You are now sharing live location with ${friend.otherUser?.username || "your friend"}.`,
        );
      }
      return;
    }

    if (status.tone !== "ready") return;

    const result = await inviteFriendToLiveShare(friend.otherUserId);
    if (result?.ok) {
      setInviteFeedback(
        `Invite sent to ${friend.otherUser?.username || friend.otherUser?.email || "your friend"}.`,
      );
    }
  }

  const filteredFriends = friends.filter((friend) => {
    const needle = friendQuery.trim().toLowerCase();
    if (!needle) return true;
    const haystack =
      `${friend.otherUser?.username || ""} ${friend.otherUser?.email || ""}`.toLowerCase();
    return haystack.includes(needle);
  });

  const visiblePeers = peers.filter((item) => item.liveLocation);
  const inviteToAccept =
    incomingInvites.find((item) => item.id === deepLinkInviteIdRef.current) ||
    incomingInvites[0] ||
    null;
  const safeVisiblePeers = visiblePeers.filter((peer) =>
    isValidLatLng(peer?.liveLocation),
  );
  const safeSelfPosition = isValidLatLng(self) ? [self.lat, self.lng] : null;
  const safeCenter = isValidCenter(center)
    ? center
    : safeSelfPosition ||
      (safeVisiblePeers[0]?.liveLocation
        ? [
            safeVisiblePeers[0].liveLocation.lat,
            safeVisiblePeers[0].liveLocation.lng,
          ]
        : [47.918, 106.917]);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col gap-3 overflow-hidden p-3 md:gap-4 md:p-4">
      <section className="relative overflow-hidden rounded-[1.8rem] border border-cyan-300/16 bg-[linear-gradient(145deg,#09111f_0%,#101f35_48%,#1a1233_100%)] p-4 shadow-[0_28px_64px_-36px_rgba(0,0,0,0.88)] md:p-5">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(34,211,238,0.16),transparent_34%),radial-gradient(circle_at_bottom_right,rgba(236,72,153,0.16),transparent_30%),linear-gradient(120deg,transparent_0%,rgba(255,255,255,0.04)_42%,transparent_66%)]" />
        <div className="relative z-[1] flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="inline-flex rounded-full border border-cyan-300/20 bg-cyan-300/10 px-3 py-1 text-[0.66rem] font-black uppercase tracking-[0.22em] text-cyan-50">
              Live Map
            </div>
            <h1 className="mt-3 text-2xl font-black tracking-[-0.04em] text-white md:text-[2.45rem]">
              Share your live location and reveal your people.
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-cyan-50/78 md:text-[0.95rem]">
              The map stays blurred until you share. Once live sharing is on,
              invited friends can appear here and update every 10 seconds.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[0.7rem]">
              <span className="rounded-full border border-cyan-300/18 bg-cyan-300/10 px-3 py-1 font-black uppercase tracking-[0.18em] text-cyan-50">
                {sharingEnabled
                  ? isSharing
                    ? "Sharing live"
                    : "Starting share"
                  : "Map locked"}
              </span>
              <span className="rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 font-semibold uppercase tracking-[0.14em] text-white/70">
                {safeVisiblePeers.length} live friend
                {safeVisiblePeers.length === 1 ? "" : "s"}
              </span>
              {lastSelfSeenAt ? (
                <span className="rounded-full border border-white/10 bg-black/18 px-3 py-1 font-medium text-white/62">
                  Last sent {formatDate(lastSelfSeenAt)}
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleInvite}
              className="rounded-[1rem] border border-cyan-300/22 bg-cyan-300/10 px-4 py-2.5 text-[0.78rem] font-black uppercase tracking-[0.16em] text-cyan-50 transition hover:border-cyan-200/34 hover:bg-cyan-300/14"
            >
              Invite friend
            </button>
            {sharingEnabled ? (
              <button
                type="button"
                onClick={stopLiveSharing}
                className="rounded-[1rem] border border-white/10 bg-white/[0.05] px-4 py-2.5 text-[0.78rem] font-black uppercase tracking-[0.16em] text-white transition hover:bg-white/[0.08]"
              >
                Stop sharing
              </button>
            ) : null}
          </div>
        </div>

        {inviteOpen ? (
          <div className="relative z-[1] mt-4 max-h-[15.5rem] overflow-y-auto rounded-[1.45rem] border border-white/10 bg-[rgba(4,10,20,0.72)] p-4 backdrop-blur-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-white">
                  Invite a friend
                </p>
                <p className="mt-1 text-sm text-white/64">
                  Search your accepted friends and send them into your live map.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadFriends()}
                disabled={friendsLoading}
                className="rounded-full border border-white/10 bg-white/[0.05] px-3 py-1.5 text-[0.7rem] font-black uppercase tracking-[0.14em] text-white/72 transition hover:bg-white/[0.08] disabled:opacity-60"
              >
                {friendsLoading ? "Refreshing..." : "Refresh"}
              </button>
            </div>

            <input
              value={friendQuery}
              onChange={(event) => setFriendQuery(event.target.value)}
              placeholder="Search friend by username or email"
              className="mt-4 w-full rounded-[1.1rem] border border-white/10 bg-black/18 px-4 py-3 text-sm text-white outline-none transition placeholder:text-white/32 focus:border-cyan-300/24"
            />

            {inviteFeedback ? (
              <div className="mt-3 rounded-[1rem] border border-cyan-300/18 bg-cyan-300/10 px-4 py-3 text-sm text-cyan-50">
                {inviteFeedback}
              </div>
            ) : null}

            {friendsError ? (
              <div className="mt-3 rounded-[1rem] border border-rose-300/18 bg-rose-400/10 px-4 py-3 text-sm text-rose-100">
                {friendsError}
              </div>
            ) : null}

            <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {friendsLoading ? (
                <RequestStateCard title="Loading friends" variant="loading" />
              ) : filteredFriends.length === 0 ? (
                <RequestStateCard
                  title="No friends found"
                  message="Try another search or add more friends first."
                />
              ) : (
                filteredFriends.map((friend) => {
                  const status = getFriendStatus(
                    friend,
                    peers,
                    incomingInvites,
                    outgoingInvites,
                  );
                  const label =
                    friend.otherUser?.username ||
                    friend.otherUser?.email ||
                    "Friend";

                  return (
                    <div
                      key={friend.id}
                      className="rounded-[1.3rem] border border-white/10 bg-white/[0.04] p-4"
                    >
                      <p className="truncate text-sm font-semibold text-white">
                        {label}
                      </p>
                      <p className="mt-1 truncate text-xs text-white/56">
                        {friend.otherUser?.email || "Live map friend"}
                      </p>
                      <div className="mt-4 flex items-center justify-between gap-3">
                        <span
                          className={clsx(
                            "rounded-full border px-2.5 py-1 text-[0.62rem] font-black uppercase tracking-[0.16em]",
                            status.tone === "live"
                              ? "border-emerald-300/24 bg-emerald-300/12 text-emerald-100"
                              : status.tone === "incoming"
                                ? "border-pink-300/20 bg-pink-300/12 text-pink-100"
                                : status.tone === "pending"
                                  ? "border-white/10 bg-white/[0.05] text-white/66"
                                  : "border-cyan-300/20 bg-cyan-300/10 text-cyan-50",
                          )}
                        >
                          {status.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleInvite(friend)}
                          disabled={
                            inviteBusyId === friend.otherUserId ||
                            status.tone === "pending" ||
                            status.tone === "live"
                          }
                          className="rounded-full border border-cyan-300/20 bg-cyan-300/10 px-3 py-1.5 text-[0.66rem] font-black uppercase tracking-[0.16em] text-cyan-50 transition hover:border-cyan-200/30 hover:bg-cyan-300/14 disabled:cursor-not-allowed disabled:opacity-55"
                        >
                          {inviteBusyId === friend.otherUserId
                            ? "Sending..."
                            : status.tone === "incoming"
                              ? "Accept"
                              : status.label}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : null}
      </section>

      <section className="grid min-h-0 flex-1 gap-3 overflow-hidden xl:grid-cols-[minmax(0,1.45fr)_22rem]">
        <div className="relative min-h-[320px] overflow-hidden rounded-[1.8rem] border border-[color:var(--app-border)] bg-[color:var(--app-surface)] shadow-[var(--shadow-float)]">
          <div
            className={clsx(
              "absolute inset-0 transition duration-500",
              !sharingEnabled &&
                "pointer-events-none scale-[1.02] blur-[8px] saturate-75",
            )}
          >
            <MapContainer
              center={safeCenter}
              zoom={13}
              className="h-full w-full"
              scrollWheelZoom
            >
              <MapViewportBridge center={safeCenter} />
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />

              {safeSelfPosition ? (
                <Marker
                  position={safeSelfPosition}
                  icon={createAvatarMarkerIcon({
                    imageUrl: user?.profileImageUrl || "",
                    label: self.label || user?.username || "You",
                    accent: "linear-gradient(135deg,#42fcff,#0ea5e9)",
                    size: 24,
                  })}
                >
                  <Tooltip direction="top">You are live</Tooltip>
                </Marker>
              ) : null}

              {safeVisiblePeers.map((peer) => (
                <Marker
                  key={peer.id}
                  position={[peer.liveLocation.lat, peer.liveLocation.lng]}
                  icon={createAvatarMarkerIcon({
                    imageUrl: peer.peer?.profileImageUrl || "",
                    label: peer.peer?.username || peer.peer?.email || "Friend",
                    accent: "linear-gradient(135deg,#ff67df,#8b5cf6)",
                    size: 22,
                  })}
                >
                  <Tooltip direction="top">
                    {peer.peer?.username || peer.peer?.email || "Friend"} · live
                  </Tooltip>
                </Marker>
              ))}
            </MapContainer>
          </div>

          {!sharingEnabled ? (
            <div className="absolute inset-0 z-[10] flex items-center justify-center bg-[radial-gradient(circle_at_center,rgba(6,14,28,0.16),rgba(3,7,16,0.68))] p-6">
              <div className="max-w-md rounded-[1.8rem] border border-white/10 bg-[rgba(5,10,22,0.76)] p-6 text-center shadow-[0_24px_54px_-34px_rgba(0,0,0,0.9)] backdrop-blur-2xl">
                <p className="text-[0.7rem] font-black uppercase tracking-[0.22em] text-cyan-100/72">
                  Location gate
                </p>
                <h2 className="mt-3 text-2xl font-black tracking-[-0.03em] text-white">
                  Share before you peek
                </h2>
                <p className="mt-3 text-sm leading-7 text-white/68">
                  {inviteToAccept
                    ? `${inviteToAccept.peer?.username || inviteToAccept.peer?.email || "A friend"} invited you to share your live location.`
                    : "Turn on live sharing to reveal other live friends on the map."}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    void startLiveSharing({
                      inviteId:
                        inviteToAccept?.id || deepLinkInviteIdRef.current || "",
                    })
                  }
                  disabled={isStarting}
                  className="mt-5 inline-flex items-center justify-center rounded-[1.2rem] border border-cyan-300/28 bg-[linear-gradient(135deg,rgba(66,252,255,0.28),rgba(236,72,153,0.3))] px-5 py-3 text-sm font-black uppercase tracking-[0.18em] text-white transition hover:scale-[1.015] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isStarting
                    ? "Requesting GPS..."
                    : "Share location to view others :)"}
                </button>
                <p className="mt-3 text-xs leading-6 text-white/48">
                  Updates run every 10 seconds while the app stays open.
                  Installed PWA/browser permission gives the best background
                  behavior.
                </p>
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex min-h-0 flex-col gap-3 overflow-hidden">
          <div className="min-h-0 rounded-[1.6rem] border border-cyan-300/14 bg-[linear-gradient(180deg,rgba(10,15,34,0.95),rgba(14,12,28,0.96))] p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[0.68rem] font-black uppercase tracking-[0.18em] text-cyan-100/64">
                  Live peers
                </p>
                <h2 className="mt-2 text-lg font-bold text-white">
                  Who you can see now
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void hydrateLiveState()}
                disabled={isHydrating}
                className="rounded-full border border-white/10 bg-white/[0.05] px-3 py-1.5 text-[0.66rem] font-black uppercase tracking-[0.16em] text-white/72 transition hover:bg-white/[0.08] disabled:opacity-60"
              >
                {isHydrating ? "Refreshing..." : "Refresh"}
              </button>
            </div>

            <div className="mt-4 max-h-[13.5rem] space-y-3 overflow-y-auto pr-1">
              {visiblePeers.length === 0 ? (
                <RequestStateCard
                  title={
                    sharingEnabled
                      ? "No live friends yet"
                      : "Map is waiting for you"
                  }
                  message={
                    sharingEnabled
                      ? "Invite a friend or wait for someone to accept your live map request."
                      : "Start sharing first, then invited friends will appear here."
                  }
                />
              ) : (
                visiblePeers.map((peer) => (
                  <div
                    key={peer.id}
                    className="rounded-[1.2rem] border border-white/10 bg-white/[0.04] px-4 py-3"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 overflow-hidden rounded-full border border-white/12 bg-white/10">
                        {peer.peer?.profileImageUrl ? (
                          <img
                            src={peer.peer.profileImageUrl}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center text-xs font-black uppercase tracking-[0.14em] text-white/72">
                            {getInitials(
                              peer.peer?.username || peer.peer?.email || "F",
                            )}
                          </span>
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">
                          {peer.peer?.username || peer.peer?.email || "Friend"}
                        </p>
                        <p className="mt-1 text-xs text-emerald-200/76">
                          Live now · updated{" "}
                          {formatDate(peer.liveLocation?.updatedAt)}
                        </p>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="min-h-0 rounded-[1.6rem] border border-pink-300/14 bg-[linear-gradient(180deg,rgba(13,12,30,0.96),rgba(12,16,34,0.96))] p-4">
            <p className="text-[0.68rem] font-black uppercase tracking-[0.18em] text-pink-100/64">
              Invites
            </p>
            <h2 className="mt-2 text-lg font-bold text-white">
              Pending share requests
            </h2>
            <div className="mt-4 max-h-[13.5rem] space-y-3 overflow-y-auto pr-1">
              {incomingInvites.length === 0 && outgoingInvites.length === 0 ? (
                <RequestStateCard
                  title="No pending invites"
                  message="Live location invites sent or received will show up here."
                />
              ) : (
                <>
                  {incomingInvites.map((invite) => (
                    <div
                      key={invite.id}
                      className="rounded-[1.2rem] border border-pink-300/18 bg-pink-300/10 px-4 py-3"
                    >
                      <p className="text-sm font-semibold text-white">
                        {invite.peer?.username ||
                          invite.peer?.email ||
                          "Friend"}{" "}
                        invited you to share your live location
                      </p>
                      <div className="mt-3 flex items-center justify-between gap-3">
                        <span className="text-xs text-pink-100/72">
                          Tap accept to open GPS and go live.
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void startLiveSharing({ inviteId: invite.id })
                          }
                          disabled={isStarting}
                          className="rounded-full border border-pink-300/20 bg-white/[0.08] px-3 py-1.5 text-[0.66rem] font-black uppercase tracking-[0.16em] text-white transition hover:bg-white/[0.12] disabled:opacity-60"
                        >
                          {isStarting ? "Starting..." : "Accept"}
                        </button>
                      </div>
                    </div>
                  ))}

                  {outgoingInvites.map((invite) => (
                    <div
                      key={invite.id}
                      className="rounded-[1.2rem] border border-white/10 bg-white/[0.04] px-4 py-3"
                    >
                      <p className="text-sm font-semibold text-white">
                        Waiting for{" "}
                        {invite.peer?.username ||
                          invite.peer?.email ||
                          "friend"}{" "}
                        to join your live map
                      </p>
                      <p className="mt-1 text-xs text-white/56">
                        Sent {new Date(invite.createdAt).toLocaleString()}
                      </p>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {error ? (
        <div className="rounded-[1.2rem] border border-rose-300/18 bg-rose-400/10 px-4 py-3 text-sm text-rose-100">
          {error}
        </div>
      ) : null}
    </div>
  );
}
