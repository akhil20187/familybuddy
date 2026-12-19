// Talking to the family's server. On the web the app is served by that same server,
// so the address is empty; while developing it comes from .env.development.
const BASE = process.env.EXPO_PUBLIC_SERVER_URL ?? "";

/** A kid on the family iPad. */
export type Kid = { id: string; name: string; colour: string; class_name: string };
export type Device = { familyIpad: boolean; kid: Kid | null };
/** One school day's food. */
export type FoodDay = { breakfast: string; snack: string; lunch: string; note: string };
export type FoodWeek = { days: Record<string, FoodDay>; votes: Record<string, Record<string, "yum" | "no">>; updated: string | null; source: string };
/** One day's meals at home. */
export type MealDay = { breakfast: string; lunch: string; dinner: string; note: string };
/** A website login saved for Buddy (the password is never sent back). */
export type SavedLogin = { id: number; name: string; url: string; username: string; updatedAt: string; alwaysAllowed: boolean };
/** What someone wants notifications about, and their quiet hours ("22:00" to "07:00"), or none. */
export type NotifyPrefs = {
  chats: boolean;
  reminders: boolean;
  events: boolean;
  papers: boolean;
  lists: boolean;
  quiet: { from: string; to: string } | null;
  /** This person's time zone, from their device. */
  tz?: string;
};
export type Me = { id: string; name: string; username: string; role: "admin" | "member" };
/** A question from Buddy with buttons, and whether it's been answered. */
export type Ask = { choices: ("yes" | "always" | "no" | "code")[]; state: "open" | "yes" | "always" | "no" | "late" | "closed" | "code" };
/** A file in a chat message (or a linked Family paper). `url` is on the family server. */
export type ChatFile = { name: string; mime: string; size: number; url: string; removed?: true };
export type Message = { id: number; sender: "me" | "buddy"; text: string; createdAt: string; ask?: Ask; file?: ChatFile };
/** A file in Me → Files: from Buddy or added by someone, in whose chat. */
export type FamilyFile = { id: number; chat: number; owner: string; from: "me" | "buddy"; name: string; mime: string; size: number; createdAt: string; url: string };
/** The full address of a file on the family server. */
export const fileUrl = (path: string) => BASE + path;
/** One of my chats with Buddy. `title` is empty until the first message; `last` is its newest message. */
export type ChatThread = {
  id: number;
  title: string | null;
  createdAt: string;
  activeAt: string;
  last: { sender: "me" | "buddy"; text: string; createdAt: string } | null;
};
/** Who a list is for: the whole family, just me, or me and chosen people (account ids). */
export type ListSharing = { shared: "family" | "me" | "people"; people: string[]; owner: string | null; canChange: boolean };
/** `name` is how a list is kept (a private one has a mark after it); `label` is what people see. */
export type ListSummary = { name: string; label?: string; count: number; done: number; archived: boolean } & ListSharing;
export type ListItem = {
  name: string;
  due: string | null;
  added: string | null;
  by: string | null;
  fields?: Record<string, string>;
  /** Set when ticked off: who and when. */
  done?: { by: string | null; at: string } | null;
  /** Set when tidied away into the list's history. */
  archived?: string | null;
  /** Groceries only: the shop section. */
  section?: string | null;
};
/** A family paper (passport, insurance…) kept on the family server; the file opens with paperUrl. */
export type Paper = { id: number; title: string; person: string; expires: string | null; filename: string; kind: "pdf" | "photo"; addedBy: string; addedAt: string };
export type Person = { id: string; name: string; username: string; role: "admin" | "member"; joinedAt: string };
export type Effort = "" | "low" | "medium" | "high";
export type AiChoice = {
  provider: "claude" | "openai" | "google" | "openrouter" | "sarvam" | "local" | null;
  model: string;
  fileProvider: "same" | "claude";
  /** What turns the Speak button's audio into text. */
  voice: "browser" | "sarvam";
  /** How hard the model thinks before answering; "" is the model's own default. */
  effort: Effort;
  /** The last letters of each saved key, never the key itself. */
  keys: { claude: string | null; openai?: string | null; google?: string | null; openrouter?: string | null; sarvam: string | null };
  ready: boolean;
};
/** The kinds of fact Buddy keeps about a person, and how each is shown. */
export const FACT_KINDS = { health: "Health", food: "Food", likes: "Likes and dislikes", other: "Other" } as const;
export type FactKind = keyof typeof FACT_KINDS;
/** One thing Buddy remembers about a family member (or "Whole family"). */
export type Fact = { id: string; person: string; kind: FactKind; text: string; by: "buddy" | "grown-up"; at: string };
export type FamilyPerson = { id: string; name: string; kind: "kid" | "grown-up"; class_name: string; colour: string };
export type CalEvent = {
  id: string;
  title: string;
  date: string;
  end_date?: string;
  time?: string;
  end_time?: string;
  who: string[];
  repeat?: "" | "weekly" | "yearly";
  /** A birthday or anniversary: repeats every year, and the whole family is reminded. */
  kind?: "" | "birthday" | "anniversary";
  place?: string;
  link?: string;
  note?: string;
  added_by?: string;
  source?: string;
  /** Kept from the kids: hidden on the kids' iPad. */
  private?: boolean;
  /** True for events from the school (uploaded school calendar, or marked so). */
  school?: boolean;
  /** For school events: Event, Holiday, Exam, Due or Meeting. */
  tag?: string;
};
/** An event found in an uploaded file, not yet saved. */
export type FoundEvent = Omit<CalEvent, "id">;
export type Period = { start: string; end: string; name: string; detail: string; bring?: string; kind: "subject" | "food" | "other" };
export type TimetableInfo = { week: Week; updated: string | null; source: string };
export type Week = Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat", Period[]>;
export type Invite = { code: string; status: "open" | "used" | "expired"; expiresAt: string; usedBy: string | null };

/** My private link for putting the family calendar on my phone (see server/src/calendarLinks.ts). */
export type CalendarLink = {
  url: string;
  /** The same link for Apple's Calendar: opening it offers to subscribe. */
  webcal: string;
  /** Opens Google Calendar ready to add it. */
  google: string;
  createdAt: string;
  lastUsedAt: string | null;
  lastApp: string | null;
};
/** What everyone's phones show besides titles and times; the admin decides. */
export type CalendarShown = { places: boolean; notes: boolean };
export type CalendarLinkInfo = { link: CalendarLink | null; reachable: boolean } & CalendarShown;
/** For the admin: everyone's link, without the link itself. */
export type CalendarLinkUse = { userId: string; name: string; createdAt: string; lastUsedAt: string | null; lastApp: string | null; apps: string[] };

export class ApiError extends Error {
  constructor(public status: number, message: string, public body: any) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      credentials: "include",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Can't reach the family server. Check your internet and try again.", null);
  }
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON (for example a crash page): keep going with no details.
  }
  if (!res.ok) throw new ApiError(res.status, json?.error ?? json?.message ?? "Something went wrong.", json);
  return json as T;
}

export const api = {
  me: () => call<Me>("GET", "/api/me"),
  signIn: (username: string, password: string) =>
    call("POST", "/api/auth/sign-in/username", { username: username.trim().toLowerCase(), password }),
  signOut: () => call("POST", "/api/auth/sign-out", {}),
  checkInvite: (code: string) => call<{ valid: boolean }>("GET", `/api/join/${encodeURIComponent(code)}`),
  join: (code: string, name: string, username: string, password: string) =>
    call<{ me: Me }>("POST", "/api/join", { code, name, username, password }),
  /** The admin's one-time sign-in link (a Family Buddy made by the hosted sign-up). */
  checkSetup: (code: string) => call<{ valid: boolean }>("GET", `/api/setup/${encodeURIComponent(code)}`),
  setup: (code: string, name: string, password: string) => call<{ me: Me }>("POST", "/api/setup", { code, name, password }),
  makeResetLink: (userId: string) =>
    call<{ link: string; expiresAt: string }>("POST", `/api/family/${encodeURIComponent(userId)}/reset-link`),
  checkReset: (code: string) =>
    call<{ valid: boolean; name?: string; username?: string }>("GET", `/api/reset/${encodeURIComponent(code)}`),
  reset: (code: string, password: string) => call<{ me: Me }>("POST", "/api/reset", { code, password }),
  chats: () => call<ChatThread[]>("GET", "/api/chats"),
  newChat: () => call<ChatThread>("POST", "/api/chats"),
  chat: (id: number) => call<{ id: number; title: string | null }>("GET", `/api/chats/${id}`),
  messages: (chat: number) => call<Message[]>("GET", `/api/chats/${chat}/messages`),
  send: (chat: number, text: string) =>
    call<{ mine: Message; reply: Message | null }>("POST", `/api/chats/${chat}/messages`, { text }),
  /** Tap Yes / Always allow / No under one of Buddy's questions. */
  answerQuestion: (chat: number, message: number, choice: "yes" | "always" | "no" | "code", code?: string) =>
    call<{ state: Ask["state"]; reply: Message | null }>("POST", `/api/chats/${chat}/messages/${message}/answer`, { choice, ...(code ? { code } : {}) }),
  makeInvite: () => call<{ code: string; link: string; expiresAt: string }>("POST", "/api/invites"),
  invites: () => call<Invite[]>("GET", "/api/invites"),
  lists: () => call<ListSummary[]>("GET", "/api/lists"),
  list: (name: string) => call<{ name: string; label?: string; items: ListItem[] } & ListSharing>("GET", `/api/lists/${encodeURIComponent(name)}`),
  /** `justMe` only matters when this starts a new list. Answers with how the list is kept. */
  addToList: (name: string, text: string, justMe = false) =>
    call<{ list?: string }>("POST", `/api/lists/${encodeURIComponent(name)}/items`, { text, private: justMe }),
  /** null: the whole family. Otherwise the account ids who should see it (you're always one). */
  shareList: (name: string, people: string[] | null) =>
    call<ListSharing & { list?: string }>("POST", `/api/lists/${encodeURIComponent(name)}/share`, { people }),
  renameList: (name: string, to: string) => call<{ list: string; label: string }>("POST", `/api/lists/${encodeURIComponent(name)}/rename`, { to }),
  tickOff: (name: string, item: string) => call("POST", `/api/lists/${encodeURIComponent(name)}/done`, { item }),
  editItem: (name: string, item: string, text: string) =>
    call("POST", `/api/lists/${encodeURIComponent(name)}/edit`, { item, text }),
  deleteItem: (name: string, item: string) => call("POST", `/api/lists/${encodeURIComponent(name)}/delete`, { item }),
  untick: (name: string, item: string) => call("POST", `/api/lists/${encodeURIComponent(name)}/undo`, { item }),
  archiveBought: (name: string) => call("POST", `/api/lists/${encodeURIComponent(name)}/archive-bought`, {}),
  clearList: (name: string) => call("POST", `/api/lists/${encodeURIComponent(name)}/clear`, {}),
  archiveList: (name: string, archived: boolean) =>
    call("POST", `/api/lists/${encodeURIComponent(name)}/archive`, { archived }),
  family: () => call<Person[]>("GET", "/api/family"),
  facts: () => call<{ facts: Fact[] }>("GET", "/api/notes"),
  addFact: (fact: { person: string; kind: FactKind; text: string }) => call<{ fact: Fact }>("POST", "/api/notes", fact),
  editFact: (id: string, changes: Partial<{ person: string; kind: FactKind; text: string }>) =>
    call<{ fact: Fact }>("POST", `/api/notes/${encodeURIComponent(id)}/edit`, changes),
  removeFact: (id: string) => call("POST", `/api/notes/${encodeURIComponent(id)}/remove`, {}),
  /** The admin changes a grown-up's display name. */
  notifications: () => call<{ key: string; prefs: NotifyPrefs; devices: number }>("GET", "/api/notifications"),
  addNotifyDevice: (subscription: unknown) => call("POST", "/api/notifications/devices", subscription),
  removeNotifyDevice: (endpoint: string) => call("POST", "/api/notifications/devices/remove", { endpoint }),
  saveNotifyPrefs: (prefs: NotifyPrefs) => call<NotifyPrefs>("PUT", "/api/notifications/prefs", prefs),
  testNotification: () => call("POST", "/api/notifications/test", {}),
  saveTimeZone: (tz: string) => call("POST", "/api/notifications/timezone", { tz }),
  renameGrownUp: (id: string, name: string) => call<{ name: string }>("POST", `/api/family/${encodeURIComponent(id)}/name`, { name }),
  ai: () => call<AiChoice>("GET", "/api/ai"),
  saveAi: (provider: string, model: string, key: string, fileProvider: "same" | "claude", fileKey: string, voice: "browser" | "sarvam", voiceKey: string, effort: Effort) =>
    call<AiChoice>("PUT", "/api/ai", { provider, model, key, file_provider: fileProvider, file_key: fileKey, voice, voice_key: voiceKey, effort }),
  files: () => call<FamilyFile[]>("GET", "/api/files"),
  removeFile: (id: number) => call("POST", `/api/files/${id}/remove`, {}),
  /** Upload a file into one of my chats, with what I typed (if anything); Buddy is sent it too. */
  sendFile: async (chat: number, file: Blob, name: string, text: string) => {
    const form = new FormData();
    form.append("file", file, name);
    if (text) form.append("text", text);
    let res: Response;
    try {
      res = await fetch(BASE + `/api/chats/${chat}/files`, { method: "POST", credentials: "include", body: form });
    } catch {
      throw new ApiError(0, "Can't reach the family server. Check your internet and try again.", null);
    }
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, body?.error ?? "Couldn't send that file.", body);
    return body as { mine: Message; reply: Message | null };
  },
  /** Whether the Speak button uses Sarvam (true) or the browser's own speech-to-text. */
  voiceMode: () => call<{ sarvam: boolean }>("GET", "/api/transcribe"),
  /** Send a recording; Sarvam sends back what was said. */
  transcribe: async (audio: Blob, name: string) => {
    const form = new FormData();
    form.append("audio", audio, name);
    let res: Response;
    try {
      res = await fetch(BASE + "/api/transcribe", { method: "POST", credentials: "include", body: form });
    } catch {
      throw new ApiError(0, "Can't reach the family server. Check your internet and try again.", null);
    }
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, body?.error ?? "Couldn't turn that into text.", body);
    return body as { text: string };
  },
  people: () => call<FamilyPerson[]>("GET", "/api/people"),
  addPerson: (name: string, class_name: string) => call<{ person: FamilyPerson }>("POST", "/api/people", { name, class_name, kind: "kid" }),
  removePerson: (id: string) => call("POST", `/api/people/${encodeURIComponent(id)}/remove`, {}),
  calendar: (from: string, to: string) => call<CalEvent[]>("GET", `/api/calendar?from=${from}&to=${to}`),
  addEvent: (event: Partial<CalEvent>) => call<{ event: CalEvent }>("POST", "/api/calendar", { event }),
  changeEvent: (id: string, changes: Partial<CalEvent>) => call("POST", `/api/calendar/${encodeURIComponent(id)}/edit`, { changes }),
  removeEvent: (id: string) => call("POST", `/api/calendar/${encodeURIComponent(id)}/remove`, {}),
  addEvents: (events: FoundEvent[]) => call<{ added: number; already: number }>("POST", "/api/calendar/add-many", { events }),
  /** Send a school calendar PDF or photo; Buddy reads it and sends back what it found, unsaved. */
  readCalendarFile: async (form: FormData) => {
    let res: Response;
    try {
      res = await fetch(BASE + "/api/calendar/read", { method: "POST", credentials: "include", body: form });
    } catch {
      throw new ApiError(0, "Can't reach the family server. Check your internet and try again.", null);
    }
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, body?.error ?? "Buddy couldn't read that file.", body);
    return body as { events: FoundEvent[] };
  },
  timetable: (name: string) => call<TimetableInfo>("GET", `/api/timetable/${encodeURIComponent(name)}`),
  saveTimetable: (name: string, week: Week, source = "") =>
    call<{ week: Week }>("POST", `/api/timetable/${encodeURIComponent(name)}`, { week, source }),
  event: (id: string) => call<CalEvent>("GET", `/api/calendar/${encodeURIComponent(id)}`),
  /** Send a timetable PDF or photo; Buddy reads it and sends back the week it found, unsaved. */
  readTimetableFile: async (form: FormData) => {
    let res: Response;
    try {
      res = await fetch(BASE + "/api/timetable/read", { method: "POST", credentials: "include", body: form });
    } catch {
      throw new ApiError(0, "Can't reach the family server. Check your internet and try again.", null);
    }
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, body?.error ?? "Buddy couldn't read that file.", body);
    return body as { week: Week };
  },
  /** Who has a profile photo: { "user:<id>" | "person:<id>": when it last changed }. */
  photos: () => call<Record<string, number>>("GET", "/api/photos"),
  photoUrl: (key: string, version: number) => `${BASE}/api/photos/${encodeURIComponent(key)}?v=${version}`,
  uploadPhoto: async (key: string, form: FormData) => {
    let res: Response;
    try {
      res = await fetch(BASE + `/api/photos/${encodeURIComponent(key)}`, { method: "POST", credentials: "include", body: form });
    } catch {
      throw new ApiError(0, "Can't reach the family server. Check your internet and try again.", null);
    }
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, body?.error ?? "That photo couldn't be saved.", body);
  },
  removePhoto: (key: string) => call("POST", `/api/photos/${encodeURIComponent(key)}/remove`, {}),
  changePerson: (id: string, changes: { class_name?: string }) =>
    call<{ person: FamilyPerson }>("POST", `/api/people/${encodeURIComponent(id)}/edit`, changes),
  papers: () => call<Paper[]>("GET", "/api/papers"),
  paperUrl: (id: number) => `${BASE}/api/papers/${id}/file`,
  addPaper: async (form: FormData) => {
    let res: Response;
    try {
      res = await fetch(BASE + "/api/papers", { method: "POST", credentials: "include", body: form });
    } catch {
      throw new ApiError(0, "Can't reach the family server. Check your internet and try again.", null);
    }
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, body?.error ?? "That paper couldn't be saved.", body);
    return body as { id: number };
  },
  changePaper: (id: number, changes: { title?: string; person?: string; expires?: string | null }) =>
    call("POST", `/api/papers/${id}/edit`, changes),
  removePaper: (id: number) => call("POST", `/api/papers/${id}/remove`, {}),
  device: () => call<Device>("GET", "/api/device"),
  makeFamilyIpad: () => call("POST", "/api/device", {}),
  forgetFamilyIpad: () => call("POST", "/api/device/forget", {}),
  deviceKids: () => call<Kid[]>("GET", "/api/device/kids"),
  pickKid: (id: string) => call<{ kid: Kid }>("POST", "/api/device/kid", { id }),
  leaveKid: () => call("POST", "/api/device/leave-kid", {}),
  meals: (from: string, to: string) => call<{ days: Record<string, MealDay>; updated: string | null }>("GET", `/api/meals?${new URLSearchParams({ from, to })}`),
  saveMeals: (days: Record<string, Partial<MealDay>>) => call<{ saved: number }>("POST", "/api/meals", { days }),
  food: (from: string, to: string) => call<FoodWeek>("GET", `/api/food?${new URLSearchParams({ from, to })}`),
  saveFood: (days: Record<string, Partial<FoodDay>>, source = "") => call<{ saved: number }>("POST", "/api/food", { days, source }),
  voteFood: (date: string, vote: "yum" | "no") => call("POST", "/api/food/vote", { date, vote }),
  readMenu: async (form: FormData) => {
    let res: Response;
    try {
      res = await fetch(BASE + "/api/food/read", { method: "POST", credentials: "include", body: form });
    } catch {
      throw new ApiError(0, "Can't reach the family server. Check your internet and try again.", null);
    }
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, body?.error ?? "Buddy couldn't read that menu.", body);
    return body as { days: Record<string, FoodDay> };
  },
  /** Admin only: the address that downloads everything as one backup file. */
  backupUrl: () => `${BASE}/api/backup`,
  /** Admin only: is this Family Buddy empty (so a backup can be imported), and when was everything last downloaded? */
  backupStatus: () => call<{ empty: boolean; lastDownloaded: string | null }>("GET", "/api/backup/status"),
  /** Admin only: delete everything except the admin. */
  eraseEverything: () => call<{ ok: true }>("POST", "/api/backup/erase", { confirm: "ERASE" }),
  /** Admin only: download everything into this device's memory and save it, before erasing. */
  saveBackupCopy: async () => {
    let res: Response;
    try {
      res = await fetch(BASE + "/api/backup", { credentials: "include" });
    } catch {
      throw new ApiError(0, "Can't reach the family server. Check your internet and try again.", null);
    }
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new ApiError(res.status, body?.error ?? "The copy couldn't be downloaded, so nothing was erased.", body);
    }
    const blob = await res.blob();
    const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "family-buddy-backup.tar.gz";
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
  /** Admin only: import a backup into an empty Family Buddy. `onSent` says how much of the file has gone (0 to 1). */
  importBackup: (file: Blob, onSent: (part: number) => void) =>
    new Promise<{ made: string; keysReadable: boolean }>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", BASE + "/api/backup/import");
      xhr.withCredentials = true;
      xhr.setRequestHeader("content-type", "application/gzip");
      xhr.upload.onprogress = (e) => e.lengthComputable && onSent(e.loaded / e.total);
      xhr.onerror = () => reject(new ApiError(0, "Can't reach the family server. Check your internet and try again.", null));
      xhr.onload = () => {
        let body: any = null;
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          // not JSON: say it plainly below
        }
        if (xhr.status >= 200 && xhr.status < 300) resolve(body);
        else reject(new ApiError(xhr.status, body?.error ?? "That backup couldn't be imported. Nothing was changed.", body));
      };
      xhr.send(file);
    }),
  /** The logins vault (admin only): never returns passwords. */
  logins: () => call<SavedLogin[]>("GET", "/api/logins"),
  addLogin: (login: { name: string; url: string; username: string; password: string }) => call("POST", "/api/logins", login),
  changeLogin: (id: number, changes: { name?: string; url?: string; username?: string; password?: string }) =>
    call("POST", `/api/logins/${id}/edit`, changes),
  removeLogin: (id: number) => call("POST", `/api/logins/${id}/remove`, {}),
  askAgainForLogin: (id: number) => call("POST", `/api/logins/${id}/ask-again`, {}),
  familyName: () => call<{ name: string }>("GET", "/api/family-name"),
  calendarLink: () => call<CalendarLinkInfo>("GET", "/api/calendar-link"),
  /** Make my link, or replace it (the old one stops working). */
  newCalendarLink: () => call<CalendarLinkInfo>("POST", "/api/calendar-link"),
  removeCalendarLink: () => call<{ ok: true }>("POST", "/api/calendar-link/remove"),
  calendarLinks: () => call<CalendarLinkUse[]>("GET", "/api/calendar-links"),
  cancelCalendarLink: (userId: string) => call<{ ok: true }>("POST", `/api/calendar-links/${encodeURIComponent(userId)}/remove`),
  /** The admin turns one of them on or off: { places: true } or { notes: false }. */
  setCalendarShown: (change: Partial<CalendarShown>) => call<CalendarShown>("PUT", "/api/calendar-feed", change),
  setFamilyName: (name: string) => call<{ name: string }>("PUT", "/api/family-name", { name }),
  changePassword: (currentPassword: string, newPassword: string) =>
    call("POST", "/api/auth/change-password", { currentPassword, newPassword, revokeOtherSessions: true }),
};
