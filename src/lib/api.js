// ─── STORAGE HELPERS ──────────────────────────────────────────────────────────
export const store = {
  async get(key, shared = false) {
    try {
      const r = await window.storage.get(key, shared);
      if (r) return JSON.parse(r.value);
    } catch {}
    if (!shared) {
      try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : null; } catch {}
    }
    return null;
  },
  async set(key, value, shared = false) {
    const json = JSON.stringify(value);
    try { await window.storage.set(key, json, shared); } catch {}
    try { localStorage.setItem(key, json); } catch {}
  }
};

// ─── API LAYER ────────────────────────────────────────────────────────────────
// Change this to match wherever your server.js is running.
export const API_BASE = process.env.REACT_APP_API_URL || "http://localhost:4000";

export const api = {
  // Read/write JWT token from localStorage so the user stays logged in across sessions
  getToken: ()         => localStorage.getItem("auth_token"),
  setToken: (t)        => localStorage.setItem("auth_token", t),
  clearToken: ()       => localStorage.removeItem("auth_token"),

  async request(method, path, body) {
    const headers = { "Content-Type": "application/json" };
    const token = api.getToken();
    if (token) headers["Authorization"] = `Bearer ${token}`;
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body != null ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status });
    return data;
  },

  get:    (path)        => api.request("GET",    path, null),
  post:   (path, body)  => api.request("POST",   path, body),
  put:    (path, body)  => api.request("PUT",    path, body),
  delete: (path, body)  => api.request("DELETE", path, body),

  // Auth
  register: (body) => api.post("/api/auth/register", body),
  login:    (body) => api.post("/api/auth/login",    body),
  me:       ()     => api.get("/api/auth/me"),
  deleteAccount: (body) => api.delete("/api/auth/account", body),
  forgotPassword:      (body) => api.post("/api/auth/forgot-password",      body),
  resetPassword:       (body) => api.post("/api/auth/reset-password",       body),
  resendVerification:  (body) => api.post("/api/auth/resend-verification",  body),
  verifyEmail: (token) => fetch(`${API_BASE}/api/auth/verify-email?token=${token}`).then(r => r.json()),

  // Lift logs
  // Workout (new session-based)
  getTodaySession:    ()              => {
    // Send the device's time zone so the server's "today" matches the user's local calendar day
    let tz = "";
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch {}
    return api.get(`/api/workout/session/today${tz ? `?tz=${encodeURIComponent(tz)}` : ""}`);
  },
  addSet:             (sessionId, body) => api.post(`/api/workout/session/${sessionId}/sets`, body),
  deleteSet:          (setId)         => api.delete(`/api/workout/sets/${setId}`),
  updateSet:          (setId, body)   => api.request("PATCH", `/api/workout/sets/${setId}`, body),
  getWorkoutHistory:  (userId)        => api.get(userId ? `/api/users/${userId}/workout-history` : "/api/workout/history"), // no id: your own
  getMyPrs:           ()              => api.get("/api/workout/prs"),
  getBodyWeights:     ()              => api.get("/api/bodyweight"),
  addBodyWeight:      (weight, loggedAt) => api.post("/api/bodyweight", { weight, loggedAt }),
  deleteBodyWeight:   (id)            => api.delete(`/api/bodyweight/${id}`),
  getBodyFats:        ()              => api.get("/api/bodyfat"),
  addBodyFat:         (body)          => api.post("/api/bodyfat", body),
  deleteBodyFat:      (id)            => api.delete(`/api/bodyfat/${id}`),
  getCommunityPrs:    ()              => api.get("/api/community/prs"),
  uploadAvatar:       (file)          => {
    const fd = new FormData(); fd.append("file", file);
    return fetch(`${API_BASE}/api/profile/avatar`, { method:"POST", headers:{ Authorization:`Bearer ${api.getToken()}` }, body:fd }).then(r=>r.json());
  },
  deleteAvatar:       ()              => api.delete("/api/profile/avatar"),
  getChatAlias:       ()              => api.get("/api/profile/chat-alias"),
  updateChatAliasName: (name)         => api.put("/api/profile/chat-alias", { name }),
  uploadChatAliasAvatar: (file) => {
    const fd = new FormData(); fd.append("file", file);
    return fetch(`${API_BASE}/api/profile/chat-alias/avatar`, { method:"POST", headers:{ Authorization:`Bearer ${api.getToken()}` }, body:fd }).then(r=>r.json());
  },
  deleteChatAliasAvatar: ()           => api.delete("/api/profile/chat-alias/avatar"),
  // Meetings
  getMeetings:        ()              => api.get("/api/meetings"),
  getLiveCall:        ()              => api.get("/api/meetings/live"),
  createMeeting:      (body)          => api.post("/api/meetings", body),
  updateMeeting:      (id, body)      => api.request("PATCH", `/api/meetings/${id}`, body),
  rsvpMeeting:        (id, status)    => api.request("PATCH", `/api/meetings/${id}/rsvp`, { status }),
  cancelMeeting:      (id)            => api.delete(`/api/meetings/${id}`),
  getMeetingToken:    (id)            => api.post(`/api/meetings/${id}/token`, {}),
  leaveMeeting:       (id)            => api.post(`/api/meetings/${id}/leave`, {}),

  getMessages:   (since, before) => api.get(
    since  ? `/api/board/messages?since=${since}` :
    before ? `/api/board/messages?before=${before}&limit=${CHAT_PAGE_SIZE}` :
             `/api/board/messages?limit=${CHAT_PAGE_SIZE}`),
  // Which of the messages between two times still exist, and their reactions
  getMessageState: (from, to) => api.get(`/api/board/messages/state?from=${from}&to=${to}`),
  getChapterMessageState: (id, from, to) => api.get(`/api/chapters/${id}/messages/state?from=${from}&to=${to}`),
  postMessage:   (body) => api.post("/api/board/messages", body),
  postReaction:  (body) => api.post("/api/board/reactions", body),
  deleteMessage: (id)   => api.delete(`/api/board/messages/${id}`),

  // Admin
  getAdminUsers:  ()          => api.get("/api/admin/users"),
  adminDeleteUser:(id)         => api.delete(`/api/admin/users/${id}`),
  getNearChapter: ()           => api.get("/api/near-chapter"),
  pickNearChapter:(chapterId)  => api.post("/api/near-chapter", { chapterId }),
  adminApproveUser:(id, semi)  => api.post(`/api/admin/users/${id}/approve`, semi ? { semi: true } : {}),

  // Chapters
  getChapters:          ()              => api.get("/api/chapters"),
  createChapter:        (body)          => api.post("/api/chapters", body),
  editChapter:          (id, body)      => api.request("PATCH", `/api/chapters/${id}`, body),
  deactivateChapter:    (id)            => api.delete(`/api/chapters/${id}`),
  assignChapterAdmin:   (id, userId)    => api.post(`/api/chapters/${id}/admin`, { userId }),
  getMyMembership:      ()              => api.get("/api/chapters/my"),
  joinChapter:          (id)            => api.post(`/api/chapters/${id}/join`, {}),
  cancelJoin:           (id)            => api.delete(`/api/chapters/${id}/join`),
  getChapterRequests:   (id)            => api.get(`/api/chapters/${id}/requests`),
  resolveChapterRequest:(id, userId, action) => api.request("PATCH", `/api/chapters/${id}/requests/${userId}`, { action }),
  removeMember:         (id, userId)    => api.delete(`/api/chapters/${id}/members/${userId}`),
  getMyChapterProposal: ()              => api.get("/api/chapter-proposals/mine"),
  proposeChapter:       (body)          => api.post("/api/chapter-proposals", body),
  cancelChapterProposal:()              => api.delete("/api/chapter-proposals/mine"),
  getChapterProposals:  ()              => api.get("/api/chapter-proposals"),
  resolveChapterProposal:(userId, body) => api.request("PATCH", `/api/chapter-proposals/${userId}`, body),
  leaveChapter:         (id)            => api.delete(`/api/chapters/${id}/leave`),
  getChapterStats:      (id)            => api.get(`/api/chapters/${id}/stats`),
  getChapterCommunityUsers: (id)        => api.get(`/api/chapters/${id}/community-users`),
  getChapterMessages:   (id, since, before) => api.get(
    since  ? `/api/chapters/${id}/messages?since=${since}` :
    before ? `/api/chapters/${id}/messages?before=${before}&limit=${CHAT_PAGE_SIZE}` :
             `/api/chapters/${id}/messages?limit=${CHAT_PAGE_SIZE}`),
  postChapterMessage:   (id, body)      => api.post(`/api/chapters/${id}/messages`, body),
};

// Number of messages fetched per page (initial load and each "scroll to top" load).
// The server clamps this to 100.
export const CHAT_PAGE_SIZE = 50;
