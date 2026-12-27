import { CHAT_PAGE_SIZE, api } from "../../lib/api";

// Private messages are numbered apart from the public ones. On the page all chats share one
// set of menus and pickers that go by a message's number, so these are moved well out of
// the public ones' range: no private message can ever be taken for a public one.
const APART = 1e12;
const inwards = (m) => ({ ...m, id: m.id + APART, private: true });
const at = (id) => `/api/private/${id}`;
const message = (id, msgId) => `${at(id)}/messages/${msgId - APART}`;
const patch = (path, body) => api.request("PATCH", path, body);

export const isPrivateId = (msgId) => msgId > APART;

export const privateApi = {
  chats:   ()          => api.get("/api/private"),
  people:  ()          => api.get("/api/private/people"),
  start:   (people, name) => api.post("/api/private", name === undefined ? { people } : { people, name, group: true }),
  details: (id)        => api.get(at(id)),
  change:  (id, body)  => patch(at(id), body),
  remove:  (id)        => api.delete(at(id)),            // a group for everyone; a direct chat from my list
  leave:   (id, successor) => api.post(`${at(id)}/leave`, successor ? { successor } : {}),
  add:     (id, people) => api.post(`${at(id)}/members`, { people }),
  answer:  (id, user, yes) => api.post(`${at(id)}/requests/${user}`, { yes }),
  setAdmin: (id, user, admin) => patch(`${at(id)}/members/${user}`, { admin }),
  kick:    (id, user)  => api.delete(`${at(id)}/members/${user}`),
  block:   (id, on)    => api.post(`${at(id)}/block`, { on }),
  // Messages
  send:    (id, text)  => api.post(`${at(id)}/messages`, { text }).then(inwards),
  read:    (id, msgId) => api.post(`${at(id)}/read`, { upTo: msgId - APART }),
  react:   (id, msgId, emoji) => api.post(`${message(id, msgId)}/reaction`, { emoji }),
  report:  (id, msgId) => api.post(`${message(id, msgId)}/report`, {}),
  deleteMessage: (id, msgId) => api.delete(message(id, msgId)),
  // Arch-admin
  overview:    ()      => api.get("/api/private/admin/overview"),
  deleteGroup: (id)    => api.delete(`/api/private/admin/groups/${id}`),
  closeReport: (id, chat) => api.delete(`/api/private/admin/reports/${id}`, { chat }),
};

// How the message list fetches one private chat
export const privateSource = (id) => {
  const list = (q) => api.get(`${at(id)}/messages?${q}`).then(l => l.map(inwards));
  return {
    page:  (before) => list(`limit=${CHAT_PAGE_SIZE}${before ? `&before=${before}` : ""}`),
    since: (ts) => list(`since=${ts}`),
    state: (from, to) => api.get(`${at(id)}/messages/state?from=${from}&to=${to}`).then(s => ({
      ...s, ids: s.ids.map(i => i + APART),
      reactions: Object.fromEntries(Object.entries(s.reactions).map(([i, r]) => [Number(i) + APART, r])),
    })),
  };
};
