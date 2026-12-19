// The sign-up's few web pages, as plain HTML: the form families fill in, and the operator page.
import type { Family } from "./db.js";
import type { FamilyStats } from "./operator.js";

export const esc = (text: unknown) =>
  String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function page(title: string, body: string) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  body { font-family: system-ui, sans-serif; background: #FBF6EE; color: #2B2420; margin: 0; }
  main { max-width: 34rem; margin: 0 auto; padding: 3rem 1.25rem; }
  main.wide { max-width: 70rem; }
  h1 { font-size: 1.9rem; margin: 0 0 .5rem; }
  p { line-height: 1.5; }
  label { display: block; font-weight: 600; margin: 1.1rem 0 .35rem; }
  input, textarea { width: 100%; box-sizing: border-box; font: inherit; padding: .7rem .8rem; border: 1px solid #D8CBBB; border-radius: .6rem; background: #fff; }
  button { font: inherit; font-weight: 700; border: 0; border-radius: .6rem; padding: .75rem 1.2rem; background: #E4572E; color: #fff; cursor: pointer; margin-top: 1.4rem; }
  button.small { padding: .4rem .7rem; margin: 0 .3rem .3rem 0; font-size: .9rem; }
  button.quiet { background: #EFE5D8; color: #2B2420; }
  .error { color: #B3261E; font-weight: 600; }
  .trap { position: absolute; left: -10000px; }
  .address { display: flex; align-items: center; gap: .4rem; }
  .address span { font-weight: 600; color: #6B5E55; white-space: nowrap; }
  .says { font-size: .92rem; color: #6B5E55; margin: .4rem 0 0; min-height: 1.4em; }
  .says.free { color: #2E7D32; font-weight: 600; }
  .says.taken { color: #B3261E; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; font-size: .95rem; }
  th, td { text-align: left; padding: .6rem .5rem; border-bottom: 1px solid #E6DACB; vertical-align: top; }
  .status { font-weight: 700; }
  small { color: #6B5E55; }
  form.inline { display: inline; }
  .top { display: flex; justify-content: space-between; align-items: center; gap: 1rem; }
  .top button { margin-top: 0; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: .8rem; margin: 1.4rem 0 2rem; }
  .card { background: #fff; border: 1px solid #E6DACB; border-radius: .8rem; padding: .9rem 1rem; }
  .card b { display: block; font-size: 1.8rem; }
  .card span { color: #6B5E55; font-size: .9rem; }
</style></head>
<body>${body}</body></html>`;
}

export function signUpPage(
  familyDomain: string | undefined,
  error = "",
  typed: { email?: string; family?: string; note?: string; address?: string } = {},
) {
  const suffix = familyDomain ? `.${familyDomain}` : "";
  return page(
    "Get your own Family Buddy",
    `<main>
  <h1>Get your own Family Buddy</h1>
  <p>Buddy keeps your family's lists, reminders, calendar, meals and school papers, and each person chats with it privately.</p>
  <p>Your family gets its own Family Buddy, kept apart from every other family. We're starting with a small group of families, so we look at each sign-up by hand and email you when yours is ready.</p>
  ${error ? `<p class="error">${esc(error)}</p>` : ""}
  <form method="post" action="/signup">
    <label for="email">Your email</label>
    <input id="email" name="email" type="email" required maxlength="200" autocomplete="email" value="${esc(typed.email)}">
    <label for="family">Your family's name</label>
    <input id="family" name="family" required maxlength="60" placeholder="The Raos" value="${esc(typed.family)}">
    <label for="address">${familyDomain ? "Your family's address" : "A short name for your Family Buddy"}</label>
    <div class="address"><input id="address" name="address" required minlength="3" maxlength="30" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="raos" value="${esc(typed.address)}">${suffix ? `<span>${esc(suffix)}</span>` : ""}</div>
    <p id="address-says" class="says" aria-live="polite">${familyDomain ? `Where your family will open Family Buddy. Letters, numbers and dashes.` : "Letters, numbers and dashes."}</p>
    <label for="note">Anything you'd like us to know? (optional)</label>
    <textarea id="note" name="note" rows="3" maxlength="1000">${esc(typed.note)}</textarea>
    <div class="trap" aria-hidden="true"><label for="website">Leave this empty</label><input id="website" name="website" tabindex="-1" autocomplete="off"></div>
    <button type="submit">Ask for my Family Buddy</button>
  </form>
</main>
<script>
{
  // Suggest an address from the family's name, and say while they type whether it's free.
  const family = document.getElementById("family"), address = document.getElementById("address"), says = document.getElementById("address-says");
  const suffix = ${JSON.stringify(suffix)};
  let touched = address.value !== "", timer = 0, asked = 0;
  const suggest = (name) => name.toLowerCase().normalize("NFKD").replace(/\\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").replace(/^the-/, "").slice(0, 30).replace(/-$/, "");
  const check = () => {
    clearTimeout(timer);
    const name = address.value.trim();
    if (!name) { says.textContent = ""; says.className = "says"; return; }
    timer = setTimeout(async () => {
      const mine = ++asked;
      try {
        const r = await (await fetch("/check-address?name=" + encodeURIComponent(name))).json();
        if (mine !== asked) return;
        says.textContent = r.ok ? r.name + suffix + " is free." : r.why;
        says.className = "says " + (r.ok ? "free" : "taken");
      } catch { says.textContent = ""; }
    }, 300);
  };
  family.addEventListener("input", () => { if (!touched) { address.value = suggest(family.value); check(); } });
  address.addEventListener("input", () => { touched = address.value !== ""; check(); });
  if (address.value) check();
}
</script>`,
  );
}

export function thanksPage() {
  return page(
    "Thanks!",
    `<main>
  <h1>Thanks, you're on the list</h1>
  <p>We'll email you when your Family Buddy is ready, with a link to set it up. That's usually within a day or two.</p>
</main>`,
  );
}

const STATUS_WORDS: Record<Family["status"], string> = {
  waiting: "Waiting for you",
  building: "Being made…",
  ready: "Ready",
  failed: "Didn't work",
  declined: "Declined",
  removed: "Removed",
};

function actions(f: Family) {
  const button = (action: string, label: string, quiet = false, confirm = "") =>
    `<form class="inline" method="post" action="/admin/families/${f.id}/${action}"${confirm ? ` onsubmit="return confirm('${esc(confirm)}')"` : ""}><button class="small${quiet ? " quiet" : ""}">${label}</button></form>`;
  switch (f.status) {
    case "waiting":
      return button("approve", "Approve and make it") + button("decline", "Decline", true);
    case "failed":
      return button("approve", "Try again") + (f.ref ? button("remove", "Remove", true, `Remove ${f.family_name}'s Family Buddy and everything in it?`) : "");
    case "ready":
      return (
        button("resend", "Send the email again", true) +
        button("new-link", "New sign-in link", true, `Email ${f.family_name}'s admin a new one-time sign-in link? Use this when they've forgotten their password.`) +
        button("remove", "Remove", true, `Remove ${f.family_name}'s Family Buddy and everything in it? This can't be undone.`)
      );
    default:
      return "";
  }
}

export function operatorSignInPage(error = "") {
  return page(
    "Sign in: Family sign-ups",
    `<main>
  <h1>Family sign-ups</h1>
  <p>Sign in with the operator password.</p>
  <form method="post" action="/admin/sign-in">
    <label for="password">Operator password</label>
    <input id="password" name="password" type="password" required autocomplete="current-password" autofocus>
    ${error ? `<p class="error">${esc(error)}</p>` : ""}
    <button>Sign in</button>
  </form>
</main>`,
  );
}

/** "3 hours ago", "2 days ago": how long since a family last used their Family Buddy. */
export function ago(when: string | null | undefined, now = Date.now()) {
  if (!when) return "Not yet";
  const minutes = Math.max(0, Math.round((now - new Date(when).getTime()) / 60_000));
  if (minutes < 2) return "Just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "Yesterday" : `${days} days ago`;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function operatorPage(families: Family[], hostName: string, stats: Map<number, FamilyStats | null> = new Map(), now = Date.now()) {
  const live = families.filter((f) => f.status === "ready");
  const known = live.map((f) => stats.get(f.id)).filter((x): x is FamilyStats => Boolean(x));
  const card = (value: number | string, label: string) => `<div class="card"><b>${esc(value)}</b><span>${esc(label)}</span></div>`;
  const cards = [
    card(families.filter((f) => f.status === "waiting").length, "Waiting for you"),
    card(live.length, "Families live"),
    card(known.reduce((n, x) => n + x.people, 0), "People in them"),
    card(known.filter((x) => x.lastActive && now - new Date(x.lastActive).getTime() < WEEK_MS).length, "Families active this week"),
    card(known.reduce((n, x) => n + x.messagesThisWeek, 0), "Messages to Buddy this week"),
  ].join("");
  const usage = (f: Family) => {
    if (f.status !== "ready") return "<td></td><td></td>";
    const x = stats.get(f.id);
    if (!x) return `<td colspan="2"><small>Not answering, or an older version</small></td>`;
    return `<td>${x.people}${x.activeThisWeek ? `<br><small>${x.activeThisWeek} chatted this week</small>` : ""}</td><td>${esc(ago(x.lastActive, now))}</td>`;
  };
  const rows = families
    .map(
      (f) => `<tr>
    <td><strong>${esc(f.family_name)}</strong><br><small>${esc(f.email)}</small>${f.note ? `<br><small>“${esc(f.note)}”</small>` : ""}</td>
    <td><small>${esc(f.created_at.toISOString().slice(0, 16).replace("T", " "))}</small></td>
    <td><span class="status">${STATUS_WORDS[f.status]}</span>${f.error ? `<br><span class="error">${esc(f.error)}</span>` : ""}</td>
    <td>${f.url ? `<a href="${esc(f.url)}">${esc(f.url.replace(/^https:\/\//, ""))}</a>` : `<small>Picked: ${esc(f.slug)}</small>`}</td>
    ${usage(f)}
    <td>${actions(f)}</td>
  </tr>`,
    )
    .join("");
  return page(
    "Family sign-ups",
    `<main class="wide">
  <div class="top"><h1>Family sign-ups</h1><form method="post" action="/admin/sign-out"><button class="quiet">Sign out</button></form></div>
  <div class="cards">${cards}</div>
  <p><small>New families are made on ${esc(hostName)}. A family being made takes a few minutes; reload to see how it's going. People and last active are counts only, checked every 5 minutes; we never see names or chats.</small></p>
  <table><thead><tr><th>Family</th><th>Signed up (UTC)</th><th>Status</th><th>Address</th><th>People</th><th>Last active</th><th></th></tr></thead>
  <tbody>${rows || `<tr><td colspan="7">No sign-ups yet.</td></tr>`}</tbody></table>
</main>`,
  );
}
