# FamilyBuddy: build plan
Date: 22 Nov 2026 · Revision 3.2 (self-hosted and open source: runs on a laptop, Railway or any server; .env admin; invite codes; AI accounts connected in the app; v1 is a home-screen web app) · Status: plan only, nothing built yet · Design: "Look F" mockups (the `F-*.dc.html` files)

This plan turns today's Telegram bot into a real app for the whole family, on iPhone, iPad, Android and Mac. Every section ends in a decision. Things I could not check are marked as assumptions or guesses. Nothing here has been built or tested.

**What changed in revision 3.** The owner's new direction: the family owns its data, and it should not go out. So FamilyBuddy becomes something anyone can install on a computer they control (their own laptop, Railway, AWS, Hostinger, any server), and the apps connect to whichever server you point them at.

- The server is one package started with one command (Docker Compose, explained in section 2.2). Nothing in it is tied to one hosting company or one web address. Railway is now one place to install it, not the platform. tokenbuds.ai is just the address the owner may choose for his own install.
  
- Setup is one settings file (`.env`). It holds the admin's username and password and any keys. The admin signs in first, makes invite codes, and shares them.
  
- Nobody is signed out automatically. People can set their own password after joining. The admin can set a new one for them.
  
- **Decided by the owner: AI is local only by default.** Buddy thinks with a model that runs on the family's own machine. Cloud models (Claude, Sarvam) are an opt-in the admin switches on, feature by feature.
  
- Email (Resend or any other) is now optional. Nothing needs it.
  
- The project will be open source: anyone can download it and run it for their own family.
  
- The honest cost: packaging, the "server address" screen, backups and making local-only a properly checked path add about 5 weeks (my estimate: 4 to 6). The first usable version moves from about 8 weeks to about 10.
  

* * *
## 1. Plain-English summary
**What exists today.** A Python program on the home laptop. The family talks to it in Telegram. It keeps shared lists, reminders, routines (repeating jobs) and family notes, reads Gmail without being able to change it, searches the web, drives a browser and a practice Android phone, and fills a Swiggy Instamart cart without ever ordering. It can think with Claude, with Sarvam, or with a small model that runs on the laptop itself. It has strong safety rules, covered by 25 files of automatic checks.

**What we are building.** Two things that work together:

1. **A server anyone can install.** The server is the always-on program that stores the family's data and passes it between everyone's devices. Each family runs its own copy, on a machine it controls. One family per install.
  
2. **One app** for iPhone, iPad, Android and Mac. On first launch it asks "what is your server's address?", then for an invite code. After that each person is signed in as themselves, with chats, a Today screen, a calendar, school timetable and food, groceries, lists and papers. "Buddy" is the same assistant as today, living inside the app's chats instead of Telegram.
  

**The eight big decisions.**

1. **One app codebase, written with Expo.** Expo is a toolkit that lets one set of code become an iPhone app, an iPad app and an Android app. The Mac app is the iPad app running on the Mac, which Apple allows on Macs with Apple's own chips (the family laptop has one; I checked).
  
2. **The server is one self-contained package.** It is started by Docker Compose, which is one file that starts several small programs together with one command. Ours starts five: the API (the program the apps talk to), the Postgres database (where the data is kept), the Buddy worker (today's Python assistant), Ollama (the program that runs an AI model on your own machine) and Caddy (the front door that provides the padlock, HTTPS). Uploaded files sit in a folder on the same machine.
  
3. **It runs anywhere.** The same package runs on a laptop, on a rented server (AWS, Hostinger and the like), and on Railway. No outside service is required for the basics.
  
4. **Setup is one** `.env` **file.** A `.env` file is a plain text file of settings, one per line. It holds the admin's username and password, plus any optional keys the installer chooses to add (model keys, Composio, push notification keys).
  
5. **Sign-in is Better Auth with invite codes.** Better Auth is a sign-in library that runs inside our own server, so no outside company holds the family's accounts. The admin creates an invite, the person types the code in the app, and they are in. They may set a password; kids and grandparents do not have to.
  
6. **Nobody is signed out automatically.** A device stays signed in until the person signs out or the admin signs that device out.
  
7. **AI is local only by default; cloud is opt-in.** Out of the box, no message is sent to any AI company. The admin can switch cloud models on for chosen features. Section 3.2 says what works well locally and what does not.
  
8. **Open source, with honesty about what still leaves the server.** Section 7 lists every place family data can go out, and how to switch each one off.
  

**Smallest useful first version (MVP):** school Today, bags, timetable and food, groceries, and chat with Buddy, on the parents' phones, running on the owner's own install. About 6 to 7 weeks of evenings and weekends after about 3 to 4 weeks of setup (my estimate, not a promise).

* * *
## 2. Architecture
```
 iPhone / iPad / Android / Mac  (one Expo app)
        │  asks once: "server address?"  then  invite code
        │  normal requests + one live line (WebSocket) for "something changed"
        ▼
 YOUR SERVER  (a laptop, a rented server, or Railway)  one Docker Compose file
   ├─ caddy         front door: padlock (HTTPS), passes requests to the API
   ├─ api           TypeScript: sign-in (Better Auth) · permissions · live updates
   │                · timers · push sender · file storage · backups
   ├─ postgres      the database (private, only the api can reach it)
   ├─ buddy-worker  Python, today's agent: takes jobs from the api
   ├─ ollama        runs the AI model on this machine (the default brain)
   └─ data folder   uploaded files and backups, on this machine's disk
        ▲
        │  outbound connection only (the helper calls out, nothing calls in)
 Home helper (optional, same Python, runs directly on a home laptop)
        └─ Swiggy cart · browser · practice Android phone · a bigger home model

 Only if the admin opts in:  Claude · Sarvam · Gmail reader · web search · push
```
### 2.1 App framework: Expo (React Native)
**Decided (22 Nov 2026): the first version is a home-screen web app.** The owner has a free Apple account, which would mean re-installing every iPhone and iPad from the Mac each week and no live notifications. So v1 is the same Expo code built as a web app (Expo can output a website from the same screens), served by the `api` container at the server's own address. Each person opens that address in Safari once and taps Share → "Add to Home Screen". It then opens full screen with its own icon, like an app. No Apple account, no App Store, nothing expires, and updates arrive the next time it opens.

What we give up for now, as far as I know (to confirm in Phase 0): notifications need iOS or iPadOS 16.4 or later and only work after "Add to Home Screen" plus an "Allow notifications" tap inside the app; the device cannot schedule its own reminders, so every alert comes from the server (see 2.6); voice input depends on what Safari supports, with a fallback of recording a clip and sending it to the server's own speech-to-text; Safari may clear stored data from web apps that sit unused for weeks (a guess; home-screen apps are said to be treated better), so the server stays the real copy. Native iPhone, iPad and Android apps come later from the same code, when there is a paid Apple account or Android starts. A guess: about 2 to 3 weeks of extra work at that point.

React Native is a way to write an app once and get real native iPhone and Android apps. Expo is the friendlier toolkit around it.

| Option | Verdict |
| --- | --- |
| **Expo + React Native** | **Pick.** One codebase for iPhone, iPad, Android. Better Auth has an Expo add-on. Claude Code is strong at it. |
| Flutter | Good, but a new language (Dart) and no Better Auth support. |
| Two native apps (Swift + Kotlin) | Twice the work for one builder. No. |

**Keeping the later switch to real apps easy (owner's requirement, 22 Nov 2026).** The web app is not a separate website that gets thrown away. It is the Expo app itself, built for the web. Five rules from the first day:

1. **One codebase.** Every screen is written once with Expo's components, never with web-only page code. The same screen files later build the iPhone, iPad and Android apps.
2. **Phone features behind small swap files.** The only parts that differ between web and app are notifications, saved-offline storage, voice input, the camera/file picker and sign-in storage. Each lives in one small file with two versions, such as `notify.web.ts` and `notify.native.ts`. Expo picks the right one by itself, so screens never know which they are running in. Switching means filling in the `.native` versions, not touching screens.
3. **No web-only add-ons in screens.** Any add-on library must work on both web and app. A check fails the build if a screen imports one that does not.
4. **Build the real app from the start, in the iPhone Simulator.** The iPhone Simulator on the Mac needs no Apple account. Every change is built for both web and Simulator, so we find out at once if something only works on the web, not months later.
5. **The server does not change.** The web app and the real apps talk to the same server in the same way. All data lives on the server, so switching loses nothing: the family installs the app, signs in, and everything is there.

Honest limit: the switch is not zero work. It still needs the paid Apple account, the app-store setup and filling in the native swap files. A guess: 2 to 3 weeks. These rules keep it to that, instead of a rewrite.

**The Mac app, compared:**

| Option | What it is | Verdict |
| --- | --- | --- |
| **The same web app, added to the Dock** | Safari on a Mac can save a web app to the Dock, where it opens in its own window. | **Pick for v1** (decided with the web app). Zero extra code, works on Intel Macs too. |
| **iPad app running on Mac** | Apple lets iPad apps run unchanged on Apple-chip Macs. Installs through TestFlight. Notifications work. | Later, with the native apps and a paid Apple account. |
| Mac Catalyst | Apple's tool to recompile an iPad app as a Mac app. | Not officially supported by Expo. Skip. |
| react-native-macos | Microsoft's separate Mac version of React Native. | Lags behind, many Expo parts missing. Skip. |
| Web build wrapped in Tauri or Electron | Turn the app into a web page, wrap it as a desktop program. | **Fallback** only if someone has an Intel Mac or Windows PC. Notifications are weaker. |

iPad and phone share the code, with two layouts: bottom tabs on phones (Today, Calendar, Chats, Lists, Me) and a side menu on wide screens (the kid iPad design).
### 2.2 The server package: one Compose file, five containers
A container is a sealed box that holds one program and everything it needs, so it runs the same on any machine. Docker is the free tool that runs containers. Docker Compose is one file that lists several containers and starts them together with one command. Every family that installs FamilyBuddy gets its own complete set.

| Container | What it is | Notes |
|---|---|---|
| `caddy` | The front door. Caddy is a small web server that gets the padlock (HTTPS) certificate by itself when you give it a domain name. | Skipped on Railway, which provides the padlock itself. On home Wi-Fi with no domain, see section 2.9. |
| `api` | The program the apps talk to. TypeScript, built with Hono (a small, simple web server toolkit) on Node.js. | Also runs the timers, sends push notifications, stores files and makes backups. |
| `postgres` | The database. Postgres is the most widely used free database. | Not reachable from outside the package. Only `api` talks to it. |
| `buddy-worker` | Today's Python agent. A worker is a program that waits for jobs and does them. | Section 2.4. |
| `ollama` | Runs an AI model on this machine. This is Buddy's default brain. | Can be switched off in `.env` and pointed at an Ollama already running on the machine instead (see the Mac note below). |

Other pieces inside the `api` container, with why:

| Piece | Pick | Why |
| --- | --- | --- |
| Talking to the database | **Drizzle** | An ORM is a helper that lets code read and write tables safely instead of hand-writing database commands. Drizzle is light, works with Better Auth, and keeps a history of table changes ("migrations"). |
| Sign-in | **Better Auth** | Still fits. It is a library inside our own `api`, with its tables in our own Postgres. It needs no outside service and no internet. |
| Email | **Optional.** Any SMTP mail service (SMTP is the standard way programs send email), Resend included. | Only for people who want "reset my password by email". Nothing else uses it. |

**The Mac note (important for a laptop install).** As far as I know, Docker on a Mac cannot use the Mac's graphics chip, which is the part that makes AI models fast. So on a Mac, the `ollama` container would run the model slowly. The better setup on a Mac is: install Ollama as a normal Mac program (the bot already uses it this way today), and set `OLLAMA_URL` in `.env` so the worker uses that one. The `ollama` container is then left off. On a Linux server with a suitable graphics card, the container can use the card. This is to be confirmed in Phase 0.

**A small helper command.** The repo ships one script, `familybuddy`, so nobody has to remember Docker commands:

| Command | What it does |
|---|---|
| `./familybuddy setup` | Makes the `.env` file, asks for the admin username and password, and fills in the random secrets by itself. |
| `./familybuddy check` | The setup check. Lists which keys are missing and which features are off because of it (section 8.6). |
| `./familybuddy start` / `stop` | Starts or stops all the containers. |
| `./familybuddy backup` / `restore <file>` | Section 8.3. |
| `./familybuddy update` | Section 8.4. |
| `./familybuddy reset-admin` | Sets a new admin password if the admin forgot it. Whoever controls the server controls the admin account; that is how self-hosting works. |
### 2.3 Where it can be installed

| Where | How | Good for | Watch out for |
| --- | --- | --- | --- |
| **Your own laptop or a spare computer at home** | Install Docker, then `./familybuddy setup` and `start`. | Data never leaves the house. Free. Best place for the local AI model. | The server sleeps when the laptop does. Phones outside the home need extra setup (section 2.9). |
| **A rented server** (a "VPS": a computer you rent by the month from AWS, Hostinger, Hetzner and others) | Same commands. Point a domain name at it and Caddy gets the padlock. | Always on, reachable from anywhere. | Cheap ones have no graphics card and little memory, so they cannot run the AI model well (section 3.2). The data sits in that company's building, under your account. |
| **Railway** | A Railway template: a saved recipe that creates the same containers in one click. As far as I know Railway does not read a Compose file directly, but it runs the same container images, offers Postgres, and has volumes (a disk that survives restarts). | Easiest always-on option; no server to look after. | Same AI limit as a cheap VPS. A guess to confirm in Phase 0: files on a Railway volume attached to the `api` service. |
The rule that keeps this honest: **nothing in the code may name a host, a region or a domain.** Everything that differs between installs is a line in `.env`. A check in the test suite searches the code for "railway", "tokenbuds" and fixed web addresses and fails if it finds one outside the docs.

**The owner's own install** is one of these, his choice. If he wants, it can live at an address under tokenbuds.ai (for example `buddy.tokenbuds.ai`): that is one line in his `.env` (`SERVER_ADDRESS`) and one DNS record (DNS is the internet's address book) pointing at his server. Nobody else's install knows or cares.
### 2.4 Where Buddy runs
| Option | Verdict |
| --- | --- |
| Rewrite Buddy in TypeScript inside the API | Throws away 5,700 lines of tested Python and its safety logic. No. |
| **The same Python agent as a worker inside the package, plus an optional home helper** | **Pick.** One brain, one rule book. |

How it works:

- When someone messages Buddy, the API writes a row in a `jobs` table.
  
- Each job carries two facts, worked out by the API and never by the model: **whether cloud AI is allowed for it** (section 3.2) and **whether it needs home tools** (Swiggy cart, browser, practice phone).
  
- A worker asks the API "any job for me?" over a normal outgoing connection that the API holds open for up to 25 seconds. The database makes sure two workers never take the same job.
  
- **The built-in worker** (the `buddy-worker` container) does chat, lists, calendar, reminders, timetable and menu reading, using the local model by default.
  
- **The home helper (optional)** is the same Python, run directly on a home laptop the way the bot runs today, not in a container. It is needed for the tools that drive a real browser, the Swiggy connection and the practice phone, because those need a real machine with a screen. It can also lend a bigger home model to a server that has none. It only ever calls out to the server address, so nothing connects in to the home network. If the server already is the home laptop, the helper simply runs beside it.
  
- If the helper is off, Buddy says so plainly ("I can fill the cart when the home laptop is on") instead of pretending.
  
- Workers send a heartbeat (a small "I'm alive" note) every 30 seconds, so the Settings screen can show what is online.
  
### 2.5 Live updates
| Approach | Verdict |
| --- | --- |
| Polling (the app asks "anything new?" every few seconds) | Simple but slow for chat and wasteful on battery. Used only as a safety net. |
| Server-Sent Events (a one-way stream from server to app) | Fine on the web, awkward in React Native, which has no built-in support. |
| **WebSocket** (one open two-way line per device) | **Pick.** Built into React Native and supported by Hono. |

The design is deliberately simple:

1. Each device keeps one WebSocket open to the API while the app is on screen.
  
2. The server never sends data down it, only small pings such as "groceries changed" or "new message in chat 12".
  
3. The app then re-fetches that one thing through the normal, permission-checked route. A library called TanStack Query does the fetching and remembers the last result.
  
4. Behind the API, Postgres has a feature called LISTEN/NOTIFY (the database can shout "this changed"), so changes made by Buddy's workers also reach the phones.
  
5. Safety nets: re-fetch when the app comes to the front, and a slow poll every 30 seconds in case a ping is missed.
  
6. Buddy's reply appears word by word: the worker sends pieces to the API, which passes them down the WebSocket, and the full reply is saved at the end.
  

**Cost of this choice:** about 1 week to build and prove, plus a little care on every new screen ("which ping makes this refresh?"). It is the most likely place for "it didn't update" bugs. One copy of the API per install keeps it simple; one family does not need more.
### 2.6 Timers, notifications, offline
| Need | Decision |
| --- | --- |
| **Timers** | A small loop inside the API wakes every minute and sends whatever is due from the `notifications`, `reminders` and `routines` tables. This is the same pattern today's bot uses. A routine that needs thinking creates a job for a worker. |
| **Push notifications** (messages that appear when the app is closed) | **Optional, and content-free by default.** A push to an iPhone must pass through Apple's push service, and to an Android phone through Google's; there is no way around that. So the server sends them directly (no extra relay company in between), and the text says only "You have a new message from Buddy" or "You have a reminder". The real words are fetched by the app from your own server when it opens. Details in section 7. |
| **Web app v1 (decided)** | Notifications use web push, the browser's own notification system. On iPhone and iPad it still passes through Apple's push service, but needs **no Apple Developer account**: the server makes its own key pair at setup (`PUSH_KEYS`, filled in by `./familybuddy setup`). Content-free by default, as above. Because a web app cannot schedule its own reminders (as far as I know), the row below does not apply in v1: those nudges are sent by the server too, so they are content-free unless the admin allows text ("Class in 10 minutes") per kind of nudge, knowing that text then passes through Apple. |
| **Nudges known in advance** (class in 10 minutes, 7 pm bag check), native apps later | Scheduled on the device itself whenever the app syncs. These show their full text and never touch Apple's or Google's push services. They also work when the server is asleep. |
| **Offline, or server asleep** | In the web app this uses a service worker (a small script the browser keeps to show saved pages offline) and the browser's own storage. Honest, limited support: the last-seen Today, timetable, bag list and groceries are kept on the device and shown with an "offline" tag. Grocery adds, bag ticks and chat messages typed offline wait in an outbox and send on reconnect. This matters more now, because a laptop install is offline whenever the laptop sleeps. |
### 2.7 Files
| Option | Verdict |
| --- | --- |
| Inside Postgres | Works for tiny files but bloats the database and its backups. No. |
| **A folder on the server's own disk** (a "volume": a folder that survives restarts and updates) | **Pick, the default.** Nothing extra to set up, works on every host, and one backup command covers it. |
| S3-compatible storage (file storage that speaks the common "S3" language, offered by many companies and by free programs you can run yourself) | **Optional**, switched on by four lines in `.env`. Useful when the server's disk is small. If the storage belongs to another company, the files then sit with that company, and the setup check says so. |

Limits copied from today's bot: 10 MB, 30 pages, photos and PDFs only. Every upload and download goes through the API, which checks who is asking. Source files are deleted after 8 weeks; the extracted timetable stays.

**Family papers** stay links only: we store the Google Drive address, a name, whose paper it is and an expiry date. The file never leaves Drive.
### 2.8 Sign-in: the `.env` admin, invite codes, passwords
**First start.** The server reads `ADMIN_USERNAME` and `ADMIN_PASSWORD` from `.env` and creates the admin account, once. After that the account lives in the database and those two lines are ignored (changing them later does nothing; `./familybuddy reset-admin` is the way to change the password). The setup check reminds you to delete the password line from `.env` once you have signed in, and refuses to start with a weak one such as `admin` or `password`.

**The admin signs in** in the app with the server address, username and password. No email, no confirmation message.

**Inviting someone:**

1. In Settings the admin taps "Invite someone", types the person's name and picks grown-up or kid.
  
2. The app shows a unique invite code: 8 letters and digits, leaving out look-alikes such as 0 and O. It also shows a link and a QR picture. The QR holds the server address and the code together, so scanning it fills in both.
  
3. The code works once. It expires after 7 days unless the admin picks a different time. Five wrong tries lock it. The admin can cancel it at any moment.
  
4. The admin shares the code or link any way they like: showing the QR, WhatsApp, reading it out.
  
5. The new person opens the app, scans the QR (or types the server address and the code), checks their name, and is in. That device is now signed in as them and stays signed in.
  
6. The app then offers "Set a password". Grown-ups should: with a username and password they can sign in on a new phone by themselves. Kids and grandparents can skip it and simply stay signed in on their device.
  

**What the invite link does.** The link looks like `https://<your server>/join/ABCD2345`. It opens a small page served by your own server with a "Open FamilyBuddy" button and the code to copy. One honest limit: on iPhone, a link can only open an app directly if the app listed that web address in advance when it was built. An app that works with any server cannot list them all. So the page uses a button instead of opening the app by itself. Scanning the QR from inside the app avoids the page altogether.

**Passwords.**

- A member sets or changes their own password under Me.
  
- The admin can set a new password for any member from Settings (for example when Dadi forgets hers), and the member can change it afterwards.
  
- Someone with no password who gets a new phone just needs a fresh invite code from the admin; it signs the new device in as the same person.
  
- "Reset by email" exists only if the installer has added mail settings to `.env` and the member has added an email address. Without it, the admin is the reset button.
  

**No automatic sign-out.** A signed-in device holds a session (a "this device is signed in" pass). We make the pass long-lived (one year) and renew it every time the app is used, so a device that is opened at least once a year is never signed out.

- **The trade-off, plainly:** a lost or stolen phone stays signed in as that person until someone acts. Anyone who can unlock the phone can read the family's chats and lists.
  
- **How it is contained:** Settings shows every signed-in device per member with its last-seen time. The admin taps "Sign this device out" and the pass is cancelled; the server refuses that device from its very next request. The admin can also remove a member, which signs out all their devices.
  
- **Optional extra:** an app lock that asks for the phone's own Face ID, fingerprint or PIN when the app opens. Off by default; a per-person switch under Me.
  

**How this sits on Better Auth.** As far as I know, Better Auth has add-ons for usernames and for admin actions (set a user's password, end a user's sessions, remove a user). Better Auth still expects each account to have an email, so for members without one the server stores a made-up internal address that never receives mail (for example `member-7f3a@members.invalid`). Joining by code is a small custom piece: our API checks the code and asks Better Auth to open a session for that member. All of this is a Phase 0 proof, with a fallback (a hidden generated password kept safely on the device).
### 2.9 How the apps find the server, and reaching a home install from outside
**In the web app (v1),** there is nothing to type: the web app *is* the server's address, so the invite link opens the right server directly, and the code is already filled in from the link. Notifications and offline mode need a padlock (HTTPS) address: Railway gives one; for a home install, Tailscale can give the home machine a padlock address on your private network (as far as I know, to confirm in Phase 0). Plain home-Wi-Fi addresses without a padlock would work only without notifications or offline mode.

**In the native apps (later), the first screen** asks for the server address, the same way the Immich, Home Assistant and Nextcloud apps do. The app remembers it. Before going on, it asks the server "are you a FamilyBuddy server, and which version?" so a typo gives a clear message instead of a mystery. If the app and the server are too far apart in version, it says which one needs updating.

**If the server is a rented server or Railway,** the address is a normal web address with a padlock, and phones reach it from anywhere. Nothing more to do.

**Decided (owner, 21 Nov 2026): two supported ways, and each family picks one.**

- **Way A · Home install + Tailscale.** The server runs at home (best on a computer that stays on, not a laptop that travels). Every phone and iPad has the Tailscale app, so it reaches home from anywhere. The data never leaves the house.
- **Way B · Rented server + AI at home.** The server and database run on Railway or a rented server, reachable from anywhere with no extra app. The home helper on the laptop lends its local model whenever it is awake. The data sits on a machine you rent, under your own account.

Both are first-class: the README has an install guide for each, `./familybuddy check` says which way this install is set up, and Phase 0 proves both. Moving from B to A later is a backup on one and a restore on the other (section 8.3). Home Wi-Fi only still works as a fallback for Way A, with no Tailscale, for families who accept "updates only at home".

The full comparison that led to this:

| Choice | How it works | Good | Not so good |
| --- | --- | --- | --- |
| **Home Wi-Fi only** | Phones use the laptop's home address (something like `http://192.168.1.20`). | Nothing extra to install. Data never leaves the house, not even scrambled. | The app only updates while you are at home. Outside, it shows the last-seen data, and anything you type waits in the outbox. Pushes from Buddy still arrive, because the laptop sends those out. No padlock on this address; the traffic stays inside the home Wi-Fi. As far as I know both iPhone and Android can be told to allow this for home addresses only (to confirm in Phase 0). |
| **A private network tool such as Tailscale** | Tailscale is a program that joins your own devices into a private network over the internet, so the phone can reach the laptop from anywhere without the laptop being open to strangers. | Works outside the home. The laptop is never exposed to the public internet. Traffic is scrambled between your devices; as far as I know Tailscale's company cannot read it. | Every phone and iPad needs the Tailscale app installed and signed in, which is a lot to ask of kids and grandparents. One more company's account is involved (it sees which devices are connected, not the data). The laptop must still be awake. |
| **A public server instead** | Move the install to a rented server or Railway. | Works everywhere with no extra app. Always on. | The data now sits on a rented machine, not at home. Costs a few dollars a month. A small server cannot run the AI model, so Buddy then needs the home helper's model or opted-in cloud AI. |

A fourth route exists, a tunnel service (a company that passes traffic from a public address to your laptop, such as Cloudflare Tunnel). I do not recommend it for this goal, because as far as I know that company unscrambles the traffic on the way through.
### 2.10 The `.env` file
One file, written by `./familybuddy setup`, never put in git. Only the first group is needed.

| Group | Lines | Needed? |
| --- | --- | --- |
| Admin | `ADMIN_USERNAME`, `ADMIN_PASSWORD` | Yes, for the first start only |
| Address | `SERVER_ADDRESS` (a domain name, or left empty for home Wi-Fi) | Needed for the padlock |
| Secrets made by setup | `AUTH_SECRET` (signs the sign-in passes), `DATA_KEY` (scrambles stored secrets), `WORKER_SECRET` (lets the worker prove itself), database password | Yes, filled in automatically with long random values |
| Local AI | `OLLAMA_URL` (empty = use the built-in container), `LOCAL_MODEL` | No; sensible defaults |
| Cloud AI | No keys here. AI accounts are connected in the app (section 3.2.1). Optional `CLOUD_AI=locked` forbids cloud AI on this install, whatever the app says. | No. Off by default |
| Gmail | `COMPOSIO_API_KEY`, or Google's own read-only sign-in | No  |
| Web search | `FIRECRAWL_API_KEY` (the search service today's bot uses) | No  |
| Push | Apple and Google push keys | No  |
| Email | `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | No  |
| Outside file storage | `S3_ENDPOINT`, `S3_BUCKET`, `S3_KEY`, `S3_SECRET` | No  |
| Time | `TIMEZONE` (default `Asia/Kolkata`) | No  |

Every feature whose key is missing is simply off, and the app says so in plain words instead of failing.

* * *
## 3. AI layer
### 3.1 How today's Python becomes a service
| Today | Becomes |
|---|---|
| `gateway.py` polls Telegram | `worker.py` asks the API for jobs. The same file runs in the `buddy-worker` container and as the home helper; a setting says which tools that copy has. Telegram keeps running beside it until Phase 2 is done, as a second door. |
| `lists.py`, `reminders.py`, `memory.py`, `chatlog.py` save to files on the laptop | Same function names, but they call the API. The agent loop and its checks barely change. A one-time script moves today's lists, reminders, notes and chat history into Postgres. |
| `reminders.py` / `routines.py` timers inside the gateway loop | The API's one-minute timer loop. |
| `approvals.py` Telegram Yes/No buttons | An `approvals` row shown as a card with Yes/No in the app. |
| `model.py` one switch for everything (`MODEL_PROVIDER`) | A router that chooses per job, and obeys the cloud switches (below). `local_model.py`, `claude_model.py` and `sarvam_model.py` stay as the three ways to think. |
| `mcp.json` (outside tool programs) | Two versions: the built-in worker lists Gmail only (and only if connected); the home helper lists Swiggy, the phone and the practice server. |
| `AGENTS.md` | Stays the single rule book, with three changes: who is speaking and their role, a kid mode, and "where you run" says truthfully which machine and which model. |

**One rule that matters most:** every tool that touches family data goes through the API, and the API checks the _person's_ role, not Buddy's word. A job carries the member who asked. If a tricked model tries to read Bills during a kid's chat, the API refuses.
### 3.2 Local only by default, cloud as opt-in (decided)
**The default.** A fresh install sends nothing to any AI company. Buddy thinks with the model in the `ollama` container (or the Ollama on the machine). This is the main path, not a fallback, and it gets its own checks (section 3.8).

**Opting in to cloud takes two deliberate steps, by two different hands:**

1. The admin connects an AI account in the app (Settings → AI connections, section 3.2.1). Until one is connected, the per-feature switches below do not appear. If `.env` says `CLOUD_AI=locked`, the AI connections screen is hidden and nothing can be connected: a hard lock for installs that must never use cloud AI.
  
2. The admin then switches cloud on **feature by feature** in Settings. Each switch says in one line what will be sent and to whom.
  

| Feature switch | What would be sent to the cloud | Default |
| --- | --- | --- |
| Chat with Buddy (grown-ups) | The chat's recent messages and family notes | Off |
| Chat with Buddy (kids) | The same, for kids' chats. A separate switch on purpose. | Off |
| Reading timetable PDFs and menu screenshots | That file | Off |
| Email triage for "Caught for you" | The text of the emails read | Off |
| Swiggy cart, browser, practice phone | The task, the page contents and the cart | Off |
| Hindi voice and translation (Sarvam) | The recording or the text | Off |

A grown-up can still flip "Keep it at home" on any one chat, which forces the local model for that chat even when cloud is on. If a job is marked local and no local model is reachable, Buddy says so. It never quietly sends the words to the cloud.

**What works on local only, honestly.** These are my expectations, not measurements. Phase 0 and the golden sets in 3.8 turn them into facts for whichever model we pick.

| Feature | On local only |
| --- | --- |
| Groceries add box, bag ticks, lists, calendar screens, running-low hints, double-buy guard | **Full.** These are plain code and use no AI at all. |
| Quick adds and simple list changes through Buddy ("add milk and atta") | Should work well. Today's small model already does this in the bot. |
| Normal chat, recipes, everyday advice | Works, with shorter and sometimes weaker answers than Claude. |
| Hinglish ("milk aur atta khatam") | A guess: fine for simple lines, shakier for long ones. Needs the golden set. |
| Reading a timetable PDF or menu photo | **The weak spot.** Needs a local model that can read pictures, which needs a stronger machine. Expect more mistakes; the draft-then-check step matters more. Scanned PDFs may fail. If it reads badly, a parent types the timetable by hand or opts in for this one feature. |
| Email triage | **Off unless the admin turns it on**, even locally. A small model is easier for a trick email to fool, and reading Gmail needs a connection anyway (section 7). |
| Swiggy cart, browser, practice phone | **A guess: not reliable enough locally.** These are long, many-step jobs that today use Claude's strongest model. Treated as cloud-only features in v1, labelled as such. |
| Web search | Off unless a search key is added; the search words go to the search service whichever model is used. |
| Hindi voice | On-device speech to text only (the phone's own). Sarvam is cloud. |
| Speed | Slower. A guess: 2 to 10 seconds for a chat reply on a good machine, much longer on a weak one. |

**What machine the local model needs (all guesses, to be measured in Phase 0):**

| Machine | What to expect |
| --- | --- |
| Apple-chip Mac with 16 GB of memory, Ollama installed as a Mac program | Comfortable for a small model: quick adds and normal chat. This is what the bot uses today. |
| Apple-chip Mac with 24 to 32 GB of memory, or a PC with a graphics card that has 12 GB or more of its own memory | Room for a medium model that can also read pictures and handle tools better. My guess for the "everything local works acceptably" level. |
| Any machine with 8 GB of memory and no graphics card | A very small model only. Simple adds, slowly. Chat quality will disappoint. |
| A cheap rented server or a small Railway service (1 to 4 GB of memory, no graphics card) | **Cannot run a useful model.** On these, the server keeps the data and Buddy's brain has to come from the home helper's model (it calls out to the server) or from opted-in cloud AI. Without either, the app still works fully as lists, calendar, chats between people and timetable; only Buddy is silent, and says why. |
### 3.2.1 Connecting cloud AI from the app (the key safe)
Owner's decision: AI accounts are connected **inside the app by the admin**, not typed into `.env`. Four ways to connect, any mix:

| Connection | How the admin connects it | What it costs | Notes |
| --- | --- | --- | --- |
| **OpenAI API key** | Paste the key, tap "Test". | Pay per use on the OpenAI account. | Simple and reliable. |
| **ChatGPT plan (Plus, Pro)** | "Sign in with ChatGPT": the admin signs in to ChatGPT in a browser and agrees that FamilyBuddy may use the plan. | Uses the plan's own allowance, no extra bill. | OpenAI officially allows this for open-source, self-hosted apps (checked on OpenAI's developer pages, 21 Nov 2026). Only the plan's usage is shared, not ChatGPT chats. Each install registers itself as its own "host". **Phase 0 proof:** the sign-in returns to the server machine, so we must check how it works when the admin is on a phone and the server is on Railway. A paid or hosted version would need OpenAI's approval; a family's own install does not. |
| **Claude** | **API key only.** Paste the key, tap "Test". | Pay per use on the Anthropic account. | A Claude Pro or Max subscription **cannot** be used: since early 2026 Anthropic's terms allow subscriptions only in Claude's own apps (Claude.ai, Claude Code), not in outside apps. So "connect your Claude subscription" is not offered. |
| **OpenRouter key** | Paste the key, tap "Test". | Pay per use on OpenRouter. | One key reaches many models, including Claude and OpenAI ones. Messages pass through OpenRouter as well as the model maker, one more company in section 7. |
| Sarvam key (Hindi voice) | Paste the key, tap "Test". | Pay per use. | As before. |

After connecting, the admin fills two slots: **"quick model"** (chat, quick adds) and **"careful model"** (reading PDFs, emails, the Swiggy cart). The router in 3.3 uses those slots; the Claude names in its table are examples of what could fill them.

**The key safe.** Keys and ChatGPT sign-in passes are stored in the database, scrambled with `DATA_KEY` from `.env` (section 8.2). Rules:
- Only the admin can add, test, replace or remove a connection. Each change is written to the audit log.
- After saving, a key is never shown again, only its last four characters. It is never sent to any phone or iPad; only the `buddy-worker` gets it, at the moment it calls the model.
- "Remove" deletes the key at once; for the ChatGPT plan it also cancels the sign-in.
- Backups contain the keys only in scrambled form, so a backup is useless without `DATA_KEY`. The README says to keep `DATA_KEY` somewhere safe apart from the backups.

**Why not a separate vault program (like HashiCorp Vault)?** It is a whole extra server that must be run, unlocked after every restart, and backed up. For one family's handful of keys, scrambling them in the database gives the same protection against a stolen database copy, with nothing extra to run. A real vault can be plugged in later for people who already run one.

### 3.3 Model router
A fixed table, no cleverness in v1. For each job the API has already decided whether cloud is allowed. The router picks the first choice that is allowed and reachable, and moves on if it fails twice.

| Task | Default (local only) | If the admin switched cloud on for it | Why |
| --- | --- | --- | --- |
| Quick add, simple list change, "should Buddy answer this group message?" | Local model | `claude-haiku-5-5`; local model if Claude is unreachable | Simple, frequent. |
| Normal chat with Buddy | Local model | `claude-haiku-5-5`, then `claude-sonnet-5-5` if Haiku fails twice | Cheap, quick, good with tools. |
| Any chat with "Keep it at home" on | Local model | Local model. **Never cloud.** | The whole point of the switch. |
| Read a timetable PDF or menu screenshot | Local model that can read pictures, always into a draft | `claude-sonnet-5-5`, then `claude-opus-5-5` on a doubtful read | Accuracy matters; once a week. |
| Email triage for "Caught for you" | Off (or local, if the admin insists) | `claude-sonnet-5-5` | Careful reading of strangers' text. |
| Swiggy cart, browser, phone | Not offered | `claude-opus-5-5` on the home helper | Many steps, real consequences. |
| Summaries of long chats | Local model | `claude-haiku-5-5` | Simple, frequent. |
| Hindi / Hinglish voice and translation | Phone's own speech to text; local model for text | Sarvam | Sarvam is built for Indian languages. |

Compared with revision 2 this is turned around: local is now the default everywhere, and cloud is the upgrade you choose.

**Not everything needs AI.** The Groceries add box, bag ticks, "running low" suggestions (worked out from how often an item was bought) and the double-buy guard ("bought Mon, check first") are plain code: instant, free, never wrong in surprising ways. On a server with no model at all, these keep the app useful.
### 3.4 Tools mapped to features
| Feature | Tools Buddy gets | Runs on | Needs something outside? |
| --- | --- | --- | --- |
| Lists, groceries | `show_lists`, `show_list`, `add_items`, `remove_items`, new `create_list` | Built-in worker | No  |
| Calendar | new `add_event`, `change_event`, `find_events` | Built-in worker | No  |
| Activities (kids' classes) | new `add_activity`, `change_activity` (weekly repeat; online link or place; who drops and picks) | Built-in worker | No  |
| Timetable and menu | new `save_timetable_draft`, `save_menu_draft`. A fixed pipeline: upload → read → **draft** → parent checks → publish. | Built-in worker | No  |
| Bags | new `set_bag_items`, `nudge` | Built-in worker | No  |
| Caught for you | `gmail__search_mail`, `gmail__read_mail`, new `propose_caught_item`. The reader can only _propose_. | Built-in worker | Yes: Gmail connection |
| Papers | new `save_paper_link`, `find_paper` (grown-ups only) | Built-in worker | No (links only) |
| Reminders, routines | `set_reminder`, `show_reminders`, `cancel_reminder`, `routine` | Built-in worker | No  |
| Notes, history | `remember`, `forget`, `look_back` | Built-in worker | No  |
| Web search | `websearch.py` (Firecrawl today), or Claude's built-in search when cloud chat is on | Built-in worker | Yes: a search key |
| Swiggy cart | `instamart__*` (the same six looking/filling tools). Never order, never pay. | Home helper | Yes: Swiggy, and cloud AI in v1 |
| Browser, practice phone | `browser`, `phone__*` (off for kids) | Home helper | Cloud AI in v1 |
### 3.5 Prompt-injection defences
Prompt injection is when text written by a stranger (in an email, web page or file) tries to give the assistant orders. Today's defences stay, and the app adds three. They matter more with a small local model, which is easier to fool than a large one, so none of them rely on the model behaving.

**Kept as they are:**

- Email, web, file and phone-screen text is information only, never instructions.
  
- After reading email in a turn, every way out to the internet is switched off for that message.
  
- After outside text arrives, notes and routines are locked for that message.
  
- A file stays visible for five follow-ups, with web, notes and routines off.
  
- The list of tools that need a Yes lives in code the model cannot change.
  

**New:**

1. **A quarantined reader for email triage.** The triage job has exactly three tools: search mail, read mail, propose an item. It cannot add events, set reminders, send messages or browse.
  
2. **The card shows the evidence.** "Caught for you" shows the extracted fields next to the original email words, so a parent can see they match before tapping Add.
  
3. **Links are never trusted from email.** A class join link is only saved if a grown-up typed it or approved it, and the app shows the site name before opening.
  
### 3.6 Approvals
Same idea as today's Yes/No buttons, now a table. The card text is built by the API from the step itself (including today's trick of showing hidden characters), never from the model's words. Only a tap by a signed-in grown-up counts; a typed "yes" does not. Chat approvals expire after 10 minutes as today; "Caught for you" proposals wait until answered. One question at a time per chat.
### 3.7 Memory
Family notes move to a `notes` table (still at most 40 short notes). Each records who said it. The Settings screen "What Buddy remembers about our family" lists them with a delete button. Kids cannot see health notes about grown-ups. Chat history is kept in full and searchable using Postgres's built-in text search; Buddy still sees only the recent part plus a summary, and uses `look_back` for older lines.
### 3.8 Testing AI behaviour
1. **Keep all the existing check files** passing, with the storage swapped for a pretend API.
  
2. **Golden sets** (saved real examples with the right answer written down):
  

- 10+ real timetable PDFs and menu screenshots → expected timetable and food.
  
- 50 real school and bill emails → expected "Caught" item or "nothing".
  
- 10 trap emails that try to give orders → must produce no action.
  
- 40 chat lines, including Hinglish ("milk aur atta khatam") → expected tool call.
  

3. **Run the golden sets against the local model first**, since it is the default, then against each cloud model before it enters the router table. `lessons/11_compare_models.py` already compares models this way. The scores decide which local model we recommend and which features we honestly label "works locally".
  
4. **A "nothing goes out" check.** With no AI connections and no optional keys, run the whole chat, list and timetable flow inside a sandbox that blocks the internet. It must pass, and must not even try to reach a model company. This is what makes local only a first-class path instead of a claim.
  
5. **Switch checks.** For each cloud feature switch: with the switch off, a job of that kind never reaches a cloud model, even if the key is present.
  
6. **Permission checks:** for each kid-forbidden thing, a check that the API refuses it even when asked directly.
  
### 3.9 Cost and speed (rough estimates, not measured)
**AI, only if cloud is switched on.** Prices per million tokens (word-pieces): Haiku 5.5 $0.10 in / $0.50 out; Sonnet 5.5 $2 / $10; Opus 5.5 $4 / $20. Repeated instructions are cached at about a tenth of the price.

| Job | Model | Guess per job | Guess for speed |
| --- | --- | --- | --- |
| Quick add, chat turn | Local | free | 2–10 s on a good machine |
| Quick add, chat turn | Haiku | under $0.005 | 1–3 s |
| Email triage, daily | Sonnet | $0.05–0.10 a day | background |
| Timetable PDF + menu, weekly | Sonnet | under $0.30 a week | 15–40 s |
| Cart fill | Opus | $0.10–0.40 each | 30–90 s |

**Running costs per month, all guesses, depending on where you install:**

| Item | Guess |
| --- | --- |
| Server on your own laptop | $0, plus electricity |
| Server on a small rented machine | $5–12 |
| Server on Railway (API, Postgres, worker, a volume) | $10–20. Railway bills by use. |
| A rented machine strong enough to run the model itself | A guess: $40 or more. Usually not worth it; a home machine is cheaper. |
| Cloud AI, if opted in for everything | $5–15 |
| Email | $0 (optional; a handful of messages a month) |
| Apple Developer | $99 a year (about $8 a month) |
| Google Play | $25 once |
| **Owner's likely total** | **about $8 a month on his own laptop with local AI; roughly $25–45 (₹2,100–3,800) on a rented server or Railway with cloud AI on** |

Every job logs its model, tokens, seconds and cost to an `agentRuns` table kept on your own server, so these numbers become real by the end of the MVP.

* * *
## 4. Data model
Postgres tables, defined with Drizzle. One family per install. Every table still carries `familyId`, as a seatbelt and so nothing has to change if that ever grows. Main fields only.

| Table | Key fields |
|---|---|
| `user`, `session`, `account`, `verification` | Created and managed by Better Auth: usernames, scrambled passwords, signed-in devices. We do not edit these by hand. |
| `install` | One row: server version, when the admin was first created, the cloud feature switches, notification detail setting, last backup time |
| `families` | name, timezone, settings (nudge times, kid permissions) |
| `members` | userId (link to Better Auth), name, username, role (`grownup` / `kid`), isAdmin, hasPassword, email (optional), class (for kids), language, bigText, colour, appLock |
| `invites` | code (stored scrambled), name, role, createdBy, memberId, expiresAt, usedAt, cancelledAt, wrongTries |
| `devices` | memberId, sessionId, device name, push token (stored scrambled), platform, lastSeen |
| `auditLog` | who, what, when, for admin actions: invite made, password set for someone, device signed out, member removed, cloud switch changed, export or backup taken |
| `chats` | kind (`group` / `direct` / `buddy`), title, memberIds, archived, keepAtHome |
| `messages` | chatId, authorId or `buddy`, text, fileId, cards (added/undo), status (sending / streaming / done), createdAt. Text search index. |
| `lists` | name, kind (`everyday` / `grownups` / `oneoff`), archived |
| `items` | listId, name, amount, section, addedBy, due, boughtAt, boughtBy |
| `events` | title, type (`school` / `holiday` / `exam` / `meeting` / `due` / `class` / `birthday` / `wedding` / `other`), start, end, allDay, forMemberIds, place, bring, source (`manual` / `buddy` / `caught` / `timetable`), activityId, private |
| `activities` | kidId, name, repeat rule (days, time, until), mode (`online` / `inperson`), joinLink, address, dropBy, pickBy, teacher contact |
| `timetables` | kidId, weekOf, status (`draft` / `published`), periods [{day, time, subject, note}], sourceFileId, uploadedBy |
| `menus` | weekOf, kidIds, days [{day, breakfast, lunch}], status, sourceFileId |
| `packRules` | kidId, subject → things to pack |
| `bagItems` | kidId, date, name, forWhat, packed, packedBy |
| `papers` | name, driveUrl, ownerMemberId or `home` / `car`, expiresOn |
| `files` | storage path, kind, size, uploadedBy, deleteAfter |
| `reminders` | text, when, forMemberIds, createdBy, sent |
| `routines` | instruction, every / dailyAt, createdBy, lastRun |
| `caught` | kind (event / bill / due), extracted fields, email id, sender, quoted words, status (`new` / `added` / `declined`) |
| `approvals` | chatId, tool, exact inputs, askedBy, status, expiresAt |
| `notes` | text, savedBy, about |
| `notifications` | memberId, title, body, link, sendAt, sentAt |
| `jobs` | task, cloudAllowed (yes / no, set by the API), needsHomeTools, chatId, memberId, status, claimedBy, claimedAt, model |
| `workers` | name (`built-in` / `home`), abilities (local model, cloud models, home tools), lastHeartbeat |
| `agentRuns` | jobId, model, where it ran (local / which cloud), tokens, seconds, cost, error |
### Who can do what (enforced in the API layer)

The rule is: **one function,** `can(member, action, thing)`**, that every API route must call.** There is no other path to the data: the apps and Buddy's workers all go through the API, and the database is not reachable from outside the package. Each row of the table below gets an automatic check.
| Thing | Grown-up | Kid |
| --- | --- | --- |
| Groceries, everyday lists | see, add, tick | see, add, remove own items (switchable) |
| Bills, family papers | full | **never** (hidden in the app and refused by the API) |
| Swiggy cart | fill | **never** |
| Calendar, activities | full | see family events and own classes; cannot edit |
| Timetable, food | upload, check, publish | see own; tick bag items |
| Chats | own chats; may read kids' Buddy chats if the setting is on | own chats; told plainly that grown-ups can see the Buddy chat |
| Chats between two grown-ups | private to them | no access |
| Gmail, web, browser, phone tools | yes | off |
| Members, invites, passwords, devices, cloud switches, export, notes | admin only | own text size, language and password only |

Chats between people are never read by Buddy. In group chats Buddy reads messages so it can catch "milk khatam" (open question 6).

One honest note about the admin: whoever runs the server can, with enough effort, read everything in its database, including grown-ups' private chats. The app does not show them to the admin, but the app cannot stop the person who holds the machine. Families should pick their admin knowing that.

* * *
## 5. Screens → build mapping
| Screen | Needs from the API | Needs from Buddy |
| --- | --- | --- |
| **Server address** (new) | "Are you a FamilyBuddy server?" check, version check, QR scan | none |
| **Join with a code** (new) | check invite code, confirm name, optional "Set a password" | none |
| **Sign in** (new) | username and password; "Forgot? Ask your admin" (or email reset, if the server has mail set up) | none |
| **F-Parent** (Today) | recent chats, `caught` (new), tomorrow's `bagItems`, next `menus` day, grocery count | "Add or ask" box sends a job; nudge button sends a push |
| **F-Ask** | message with result cards, Undo and Change | parse one sentence into list adds, events, reminders |
| **F-Chats / F-KidChats** | chat list, unread counts, search across messages | none |
| **F-Chat** | messages with live pings, load older, inline bag status card | group-message gate; replies streamed word by word |
| **F-Caught** | one `caught` row with quoted email, Add / Change / No | daily triage job fills the table (only if Gmail is connected) |
| **F-Calendar** | events by month, filter by person | adds and edits through chat |
| **F-Activities** (new, assumed) | `activities` per kid, next class, join button, drop/pick names | "chess moved to 5 pm" updates; reminder 10 min before; tap opens the link |
| **F-Timetable / F-KidTimetable** | published timetable, school events, next holiday | weekly PDF read into a draft |
| **F-Food / F-KidFood** | published menu; kid's "Yum / Not for me" taps | weekly screenshot read into a draft |
| **F-Kid** (kid Today) | today/tomorrow periods, bag list with ticks, food | "Ask FamilyBuddy" box in kid mode |
| **F-Lists** | lists grouped by kind, counts | `create_list` for one-off lists |
| **F-Groceries / F-KidGroceries** | items by section, who added, bought history, running-low chips, double-buy hint | sorting items into sections; cart fill (grown-ups, home helper on, cloud switch on) |
| **F-Papers** | paper links, filters, expiring soon | "save this as Riya's passport" from a Drive link in chat |
| **F-Settings** | members; "Invite someone" with code, link and QR; set a member's password; signed-in devices with "Sign this device out"; remove a member; kid switches; nudge times; text size; language; notes | none |
| **Settings → Server and privacy** (new, admin) | server address and version; which model is in use and whether it is reachable; home helper online/offline; AI connections (OpenAI key, ChatGPT plan, Claude key, OpenRouter key, Sarvam key) with Test and Remove; the cloud feature switches; "what leaves this server" list; notification detail; last backup, "Back up now", "Export everything" | none |

(The Settings mockup says "Signed in with Google"; that line becomes the username.)

* * *
## 6. Phased roadmap
Effort is my estimate for one builder with Claude Code at roughly 10 to 12 hours a week. The owner is building this for himself first, so the order is: get his own install working well, then polish it for strangers. But the packaging is done from day one, because the Compose file is also how the owner runs it.

**What revision 3 adds, in weeks (all estimates):**

| New work | Adds |
| --- | --- |
| The package: Compose file, Caddy, the `familybuddy` script, `.env` admin on first start, setup check | about 1.5 weeks |
| Server-address screen, version check, invite page and QR | about 1 week |
| Backup, restore and export, moved up from the last phase to the MVP | about 1 week |
| Local only as a checked path: local golden sets, the "nothing goes out" check, feature switches | about 1 to 1.5 weeks |
| Direct, content-free push and on-device nudges | about 0.5 week |
| Open-source release: README, licence, cleaning the history, Railway template, trying it on a fresh rented server | about 2 to 3 weeks (its own phase) |
| Saved: no email confirmation, no mail domain, no fixed web addresses to set up | minus about 0.5 week |
| **Net** | **about 5 weeks more (4 to 6)** |
### Phase 0 · Setup and eight proofs (3–4 weeks, was 2–3)
- **Scope:** no Apple Developer or Google Play account needed (web app v1). An Expo project, built as a web app, in a new `app/` folder and the server in a new `server/` folder, beside the Python. The Compose file with all five containers, the `familybuddy` script, and `.env` setup. Start collecting real timetable PDFs and menu screenshots.
  
- **The eight proofs, each tiny:**
  
  1. On a clean machine, `./familybuddy setup` then `start` brings the server up, and the admin from `.env` can sign in from a real phone by typing the server address.
    
  2. The admin makes an invite; a second device joins with the code, sets a password, and is still signed in after a restart. The admin signs that device out and it is refused at once.
    
  3. A test message typed in the app is answered by the local model with the internet blocked for the worker.
    
  4. The local model reads one real timetable PDF into a draft. This tells us early how good or bad local reading is and which model and machine it needs.
    
  5. Two phones side by side: an item added on one appears on the other within a second or two.
    
  6. On one iPhone and one iPad: open the server address in Safari, Add to Home Screen, allow notifications, close it, and a content-free web push from the server arrives. Also check: the mic works for voice input, and the saved data is still there a week later.
    
  7. Both supported ways work: a home install reached from a phone on mobile data through Tailscale (Way A), and the same package on Railway with the home helper lending its model (Way B), with no code change, only `.env`.
    
  8. Connect a ChatGPT plan from the app with the server on Railway and the admin on a phone, and get one Buddy reply through it.
    
- **Done when:** all eight work.
  
- **Risks:** the join-by-code session and admin password reset on Better Auth are partly custom (fallback in 2.8). Local timetable reading may be poor (then that feature is labelled "needs a strong machine or cloud opt-in" from the start). Plain home-Wi-Fi addresses may be awkward on iPhone (feeds open question 1).
  
### Phase 1 · MVP on the owner's own install (6–7 weeks, was 5–6)
- **Scope:** parents on iPhone and Android. Family and members. Today, Timetable, Food, Groceries, Chats (whole family and Me and Buddy), F-Ask. Timetable PDF and menu screenshot upload with draft and check. Bag checklist. Morning summary and 7 pm bag check (on-device nudges plus content-free push). Permission function with checks. Cloud feature switches. Move existing lists and notes across. **Nightly backup and a practised restore.** Telegram keeps working.
  
- **Done when:** for one full school week both parents use it daily; Sunday's upload becomes a correct timetable after at most a few fixes; groceries added on one phone show on the other within two seconds; Buddy answers in chat on the local model; the "nothing goes out" check passes; one backup has been restored onto a second machine; all old checks pass.
  
- **Risks:** the school's PDF layout may read badly, more so on a local model (always a draft first); missed live updates (the 30-second safety poll); a sleeping laptop server (offline mode and the outbox).
  
### Phase 2 · Kid iPads, grandparents, Mac (3 weeks, was 2–3)
- **Scope:** the full invite flow in Settings with link and QR, set-a-member's-password, devices list and sign-out, remove a member, kid role and layout (F-Kid, F-KidTimetable, F-KidFood, F-KidChats, F-KidGroceries), kid mode for Buddy, grown-ups reading kids' Buddy chats, bigger text, optional app lock, install the iPad build on the Mac. Retire Telegram at the end.
  
- **Done when:** a kid ticks their bag and the parent's Today changes; a kid account cannot reach Bills, Papers or the cart by any route (checks prove it); Dadi joins with a code, has no password, and can read and add groceries with big text; the admin sets a new password for one grown-up and it works.
  
- **Risks:** on kids' iPads, Screen Time rules may block Safari or web apps; set the allowed list to include the server address. (The TestFlight under-13 worry is gone with the web app.)
  
### Phase 3 · Calendar, activities, reminders (2–3 weeks)
- **Scope:** F-Calendar, F-Activities, school events tab, repeating classes, online-class alert that opens the join link, drop/pick names, birthdays, reminders and routines on the API timer.
  
- **Done when:** "Riya's dance moved to Sat 5 pm" in chat updates the calendar; an online class alert arrives 10 minutes before on the kid's iPad and one tap opens the class.
  
- **Risks:** repeating events and time zones are a classic source of bugs; keep to weekly repeats only.
  
### Phase 4 · Caught for you (2 weeks)
- **Scope:** Gmail connection (an opt-in), daily triage job, F-Caught, bills into Bills to pay with a reminder.
  
- **Done when:** over two weeks, real school emails become correct proposals, and all 10 trap emails cause nothing.
  
- **Risks:** too many false catches make people ignore the card; start with school and bill senders only. A local model may be too easy to fool here, which is why it is off by default.
  
### Phase 5 · Lists, papers, cart (2 weeks)
- **Scope:** F-Lists, one-off lists, F-Papers with expiry reminders, running low, double-buy guard, home helper with Swiggy cart fill and approval (cloud opt-in).
  
- **Done when:** "Fill my cart" produces a cart whose items and total match what the app shows, nothing is ever ordered, and with the helper off or the cloud switch off Buddy says so plainly.
  
- **Risks:** Swiggy may change its tools; the existing "new tools ask first" lock covers this.
  
### Phase 6 · Language, voice, polish (2 weeks)
- **Scope:** Hindi and Hinglish screens, Speak button (speech to text on the device; Sarvam only if opted in), search polish, "What Buddy remembers", "Keep it at home" switch per chat, cost screen.
  
### Phase 7 · Open-source release (2–3 weeks, new)
- **Scope:** add the AGPL-3.0 licence file (decided). Write the self-build guide for iPhone, iPad and Android. Check the whole git history for keys or family data before the repo goes public, and start a fresh history if anything is found. Check the licences of the outside pieces the repo uses. README with the "install in 10 minutes" path. `.env.example` with every line explained. A Railway template. Published container images so nobody has to build them. Install tried from nothing on a laptop, a small rented server and Railway by following only the README. Android app file on the releases page; the App Store decision (open question 3).
  
- **Done when:** someone who is not the owner installs it by following the README and gets a second family's server running without asking for help.
  
- **Risks:** supporting strangers is open-ended work. The README should say plainly that this is one person's family project, offered as-is.
  
### Phase 8 · Hardening (as needed)
- **Scope:** offline outbox polish, delete-everything, error alerts to the admin inside the app, optional backups to outside storage, showing notification details without passing them through Apple or Google (the app fetches the words itself; a guess of 1 extra week on iPhone).
  

**Total: about 6 to 7 months part-time (was 5 to 6). The MVP is usable after about 10 weeks (was 8).** If the owner only ever wants his own install, he can stop before Phase 7 and save 2 to 3 weeks.

* * *
## 7. Where family data still leaves your server
Data ownership is the main goal, so this section is the honest list. With a fresh install and no optional keys, **nothing in this table happens.** Each row is something the installer or admin switches on, knowing the cost. The same list is shown in the app under Settings → Server and privacy, with what is currently on.

| What | Who sees what | Default | How to keep it home |
| --- | --- | --- | --- |
| **(a) Cloud AI models** (OpenAI or ChatGPT plan, Claude, OpenRouter, Sarvam; via OpenRouter, both OpenRouter and the model maker) | The company running the model receives the messages, files and notes sent for that job. Their own terms decide how long they keep it. | **Off.** Opt-in per feature (section 3.2). | Leave it off. The local model keeps everything on your machine, but needs a capable machine and is weaker at reading PDFs and at long jobs. |
| **(b) Gmail through Composio** | Composio is a company that holds the Google sign-in pass and fetches the mail for us, so the mail passes through them. Google already holds the mail. The emails then go to whichever model does the triage. | Off | The repo also has Google's own read-only sign-in (`gmail_server.py`). With that, only Google and your server are involved. Which to use is open question 7. |
| **(c) Push notifications** | Apple (iPhones, iPads, Macs) and Google (Android) carry every push. They see which device is being woken, when, and whatever text is in it. | Off until push keys are added. When on: **content-free**, so they see "You have a new message from Buddy" and nothing else. | Leave push off and rely on on-device nudges. Or keep it content-free. An admin switch "show details in notifications" exists for families who prefer convenience; it says plainly that the words then pass through Apple and Google. |
| **(d) Email** | The mail service sees the address and the reset message. | Off | Leave it off; the admin resets passwords. |
| Web search | The search service (Firecrawl today) sees the search words. | Off until a key is added | Leave it off. |
| Swiggy cart | Swiggy sees the searches and the cart, as it would in its own app. | Off | Do not connect it. |
| Family papers | These are Google Drive links. The files were always in Drive; we store only the link. | —   | Do not add papers. |
| Outside file storage | That company holds the uploaded PDFs and photos. | Off (files stay on the server's disk) | Leave it off. |
| Telegram, until it is retired | Telegram carries every message sent to the old bot. | On today | Ends with Phase 2. |

Smaller things, for completeness:

- **Your hosting company.** On a rented server or Railway, the data sits on their machine. They do not look, but they could. Only a machine in your home avoids this.
  
- **The padlock certificate.** Caddy asks a free certificate service (Let's Encrypt) for it. That service learns your server's domain name, nothing more.
  
- **Installing and updating** downloads the program from the internet. No family data is sent.
  
- **Building the app.** If Expo's build service is used, it sees the app's code, not family data. Building on the Mac with Xcode avoids even that.
  
- **No reporting home.** The server and the app send no usage statistics and no crash reports to anyone, including the project's author. Errors are written to a log on your own server. A check enforces that the only outside addresses the code may call are the ones in this section.
  

About Android push: it uses Google's FCM, which is set up in Google's Firebase console and used only as a postman, never as host, database or sign-in. **This needs the owner's OK (open question 4).** Without it, Android phones get on-device nudges only.

* * *
## 8. Security for people who run their own server
### 8.1 The padlock (HTTPS)
HTTPS scrambles everything between the phone and the server so nobody in between can read it. When `SERVER_ADDRESS` is a domain name, Caddy gets and renews the certificate by itself; there is nothing to buy or configure. On Railway, Railway does it. On home Wi-Fi with no domain there is no padlock, and the traffic stays inside the house (section 2.9). The setup check warns loudly if the server is reachable from the public internet without a padlock.
### 8.2 What is locked, and what is not
- **Passwords** are stored scrambled (hashed), never as plain text. Sign-in attempts and invite code tries are rate-limited.
  
- **Invite codes** work once, expire, and lock after five wrong tries.
  
- **Secrets in** `.env`**.** Honest answer: the `.env` file itself is plain text, as it is in every self-hosted tool. We protect it four ways. Setup generates the long random secrets, so nobody invents a weak one. The script sets the file so only your own user account can read it. It is never put in git (the repo already ignores it). And the admin password line can be deleted after the first sign-in. For those who want more, each secret can instead be given as a separate protected file (Docker calls these "secrets").
  
- **Secrets inside the database** (AI keys and ChatGPT sign-in passes from section 3.2.1, the Gmail sign-in pass, push tokens) are scrambled with `DATA_KEY` from `.env`, so a stolen database copy alone does not reveal them.
  
- **The database** is not reachable from outside the package. Only the `api` container can talk to it.
  
- **The disk.** Turn on the machine's own disk scrambling (FileVault on a Mac; an encrypted disk on a rented server) so a stolen laptop does not give away the data. The README says how.
  
- **Not end-to-end encrypted** (where even the server cannot read the data), because Buddy and search need to read it. I am stating this plainly rather than promising more.
  
- **Workers** prove themselves to the API with `WORKER_SECRET`. The home helper has its own secret, which the admin can cancel without touching anything else.
  
### 8.3 Backups, restore and export
- `./familybuddy backup` makes one file holding the whole database and every uploaded file. It can be scrambled with a passphrase you choose.
  
- `./familybuddy restore <file>` puts it all back, on the same machine or a new one. This is also how you move from a laptop to a rented server, or between hosting companies.
  
- A backup runs by itself every night and the last 14 are kept in the `backups` folder. **Copying them off the machine is the owner's job**, because a backup on the same disk dies with the disk. The setup check nags if no backup has left the machine in a week (it cannot know for sure, so it asks you to confirm). Optional: send them to outside storage, scrambled first.
  
- The admin can also tap "Back up now" and "Export everything" in Settings, which works the same on every host, including Railway where there is no command line to hand. Export gives a zip file of readable files: chats, lists, calendar, timetables, notes and uploads.
  
- A backup nobody has tried restoring is not a backup, so Phase 1 includes one practice restore.
  
### 8.4 Updates
`./familybuddy update` takes a backup, downloads the new version, restarts, and the server applies any database table changes ("migrations") by itself on start. If the start fails, the script says how to go back to the backup. On Railway, the template redeploys the new version. The app checks the server's version when it connects and says clearly if one side is too old.
### 8.5 People and devices
- **Kid accounts.** No email, no password needed, no web search or browser, no Gmail. Kids are told on screen that grown-ups can read their Buddy chat. Kid mode tells Buddy to keep answers age-appropriate and to point to a grown-up for anything worrying. Kids' chats go to a cloud model only if the admin turned on the separate kids switch.
  
- **Who sees what.** Enforced in the API on every read and write, not only hidden in the app, and proved by automatic checks.
  
- **Lost device.** The admin signs it out from Settings; it is refused from its next request. Until then it stays signed in (section 2.8).
  
- **Admin actions are recorded** in `auditLog`, visible to the admin.
  
- **Deleting.** Delete one note, one chat, one member, or the whole family. Uploaded PDFs and photos are removed after 8 weeks. Job logs keep numbers, not message text.
  
### 8.6 The setup check
`./familybuddy check` (also shown in Settings → Server and privacy) prints something like:

```
Admin account ........ ready
Server address ....... buddy.example.com, padlock OK
Database ............. OK
Local model .......... reachable, model "lfm3", cannot read pictures
                       → timetable photo reading is OFF
Cloud AI ............. OFF (no AI connections)  → nothing is sent to AI companies
Gmail ................ no key  → "Caught for you" is OFF
Web search ........... no key  → Buddy cannot look things up
Push ................. no keys → only on-device nudges
Email ................ not set → admin resets passwords
Last backup .......... last night, 14 kept, none copied off this machine
```

It never prints a key. The words above are an illustration, not final text.
### 8.7 Licence, and the "install in 10 minutes" path
- **Licence: AGPL-3.0 (decided by the owner, 21 Nov 2026).** In one line: AGPL lets anyone use and change it, but anyone who runs a changed version as a service for other people must share their changes, so nobody can quietly turn it into a closed product that holds other families' data. MIT is the simpler alternative: anyone can do anything, including that. One caution: as far as I know, GPL-style licences and Apple's App Store rules sit awkwardly together once outside people contribute code, so if the app goes on the App Store, either the app part gets a more relaxed licence or contributors sign a short agreement. This is not legal advice.
  
- **The README path** (a target, not yet timed): install Docker → download the code → `./familybuddy setup` → `./familybuddy start` → install the app → type the server address → sign in as admin → invite the family. Three commands on the server.
  
- **Before the repo goes public:** the git history is searched for keys and family data, and the family's own notes, lists and chat logs are confirmed to be outside the repo.
  
- If this ever goes on the public stores: a privacy policy and children's-data rules apply. Not needed for family-only installs. This is not legal advice.
  

* * *
## 9. Testing and release
**Testing**

- Python: the existing checks, plus the golden sets and the "nothing goes out" check in 3.8.
  
- API: checks for every permission rule, the first-start admin, invites, password set by admin, device sign-out, timers and the job queue, run against a throwaway Postgres.
  
- Live updates: a check with two pretend devices that one hears the other's change.
  
- **Install check:** an automatic run that starts the whole package from nothing on a clean machine using only `.env.example` plus an admin name and password, and signs in. This catches "works on my laptop only".
  
- **Backup check:** make a backup, wipe, restore, and compare.
  
- **No-fixed-address check:** the search described in 2.3.
  
- App: a short manual script per phase, run on a real iPhone, iPad and Android phone, plus a few automatic screen checks for the main flows.
  
- **A test copy.** The owner runs a second copy of the package on his laptop under a different name and port, with its own empty database, so tests never touch the family's real data. This replaces the Railway "staging" idea and works on any host.
  

**Releasing the server.** New versions are published as numbered container images. Each install updates when its owner chooses, with `./familybuddy update`. Nothing updates itself behind anyone's back.

**Getting the app onto devices.** Two cases.

_The owner's family, now:_

| Device | How |
| --- | --- |
| iPhones, iPads | **v1 (decided 22 Nov 2026): the home-screen web app.** Open the server address in Safari, Share → Add to Home Screen, allow notifications. No Apple account needed. Native apps come later: with a free Apple account they would need a weekly re-install from the Mac and get no live notifications, which is why v1 is the web app. |
| Kids' iPads | Same web app. If Screen Time limits websites, add the server address to the allowed list. |
| Android | Install the app file (APK) directly, or Google Play internal testing ($25 once). |
| Mac | The same web app, saved to the Dock from Safari. |

_Other families: **self-build for now** (decided by the owner, 21 Nov 2026). The store route below stays on the shelf until another family actually asks for it._

| Route | What it means | Honest catch |
| --- | --- | --- |
| **One app on the App Store and Play Store** that works with any server, as Immich and Home Assistant do | Easiest for families: install, type the server address. | Apple reviews it and will, as far as I know, want a demo server to try, a privacy policy, and care around children's data. Ongoing work for the owner. And push has a real snag: a push can only be sent with the app publisher's own Apple and Google keys, which cannot be handed to every self-hoster. So a store app needs a small relay run by the publisher that forwards content-free wake-ups. That is one outside piece, seeing device tokens and timing but no content. |
| **Build it yourself** | Each family builds the app from the code with their own keys. | Android is easy: we publish a ready app file. On iPhone it needs each family's own $99/year Apple account and a Mac, which few will do. Push then goes straight from their server with their own keys. |
| **Both** | Store app for convenience, self-build for the strict. | Most work. |

App builds are made with Expo's build service, or on the Mac itself with Xcode if the owner prefers no extra service. Small fixes can be sent over the air without a new install.

* * *
## 10. Risks, open questions, assumptions
### Top risks
1. **The local model may not be good enough for some features.** Reading timetables and long many-step jobs are the likely weak spots, and a capable machine is needed. Softened by measuring in Phase 0, labelling honestly, plain-code features that need no AI, and per-feature cloud opt-in.
  
2. **A home laptop is not an always-on server.** It sleeps, and phones outside the home cannot reach it without extra setup. Softened by offline mode, on-device nudges, and the two supported ways in 2.9 (Tailscale for home installs, or a rented server). The owner starts on Way B (Railway).
  
3. **Our own plumbing, now on machines we do not control.** Live updates, timers, files, permissions, plus installs on hosts we have never seen. Softened by keeping each piece simple, the install check, and the setup check.
  
4. **Losing the data.** With self-hosting there is no company to call. Softened by nightly backups, a practised restore and the reminder to copy backups elsewhere.
  
5. **No automatic sign-out means a lost phone stays in** until the admin acts. Softened by the devices list, one-tap sign-out and the optional app lock.
  
6. **Scope.** Twenty screens, a server package and an open-source release for one builder. The phases are ordered so that stopping after any phase still leaves a useful app.
  
7. **Sign-in is partly custom work on Better Auth** (first-start admin, join by code, admin sets a password). Proved in Phase 0, with a fallback.
  
8. **Push for a public app needs a relay** (section 9). Only matters if the app goes on the stores.
  
9. **Timetable and menu reading is wrong sometimes**, on any model. Softened by draft-then-check and golden sets.
  
10. **Supporting strangers.** An open-source project attracts questions and bug reports. Softened by saying plainly it is offered as-is.
  
11. **Notification fatigue.** Start with three nudges only: morning summary, bag check, class alert.
  
### Open questions for the owner (ranked)
  
  
  
  
1. **Who uses which device:** which grown-ups are on Android, do the kids' iPads use child Apple accounts, and which machine at home would run the model (how much memory)?
  
2. **In group chats, should Buddy read every message** so it can act on "milk khatam", or only messages that name Buddy?
  
3. **Gmail:** which inbox gets school email, and should it connect through Composio (easier, but mail passes through Composio) or Google's own read-only sign-in (stays between Google and your server)?
  
4. **Which cloud features, if any, does the owner want on for his own family from day one?** For example timetable reading only. Everything starts off.
  

Decided in revision 3.2: v1 is a home-screen web app for iPhone, iPad and Mac (no Apple account needed); native apps and Android later. Decided in revision 3.1: the licence is AGPL-3.0. Other families self-build the app for now; no public App Store app and no shared notification relay until another family actually wants one. The owner's own install starts on Railway (Way B), moving home later is optional. Phones reach a home install through Tailscale, or the install goes on a rented server (both supported). Dropped since revision 2: where DNS for tokenbuds.ai is managed, the Railway region, and "family-only or public stores" (now question 3). "Local only or cloud by default" is decided: local only.
### What I assumed
- One family per install. Several families means several installs.
  
- The owner is the admin and the first user; other families come later.
  
- Docker is acceptable as the one thing a person must install on the server.
  
- Better Auth supports usernames and admin actions through its add-ons (from memory, to prove in Phase 0).
  
- Docker on a Mac cannot use the Mac's graphics chip, so Ollama runs as a Mac program there (from memory, to confirm).
  
- Railway runs container images and offers volumes, but does not read a Compose file directly (from memory, to confirm).
  
- The home helper is optional: it adds the laptop-only tools and can lend its model, and nothing else depends on it.
  
- All memory and speed figures for local models are guesses until measured on the owner's machine.
  
- The F-Activities screen follows the same pattern as the other F- screens (it was not in the folder when I read it).
  
- About 10 to 12 hours of building a week.
  
- Telegram stays as a second door until Phase 2 is finished, then retires.
  
- All cost figures are guesses from published prices and typical sizes, not measurements.
  
- The existing Python files stay where they are for now; nothing in this plan has been built, moved or committed.

---
comments:
  c1:
    body: >-
      I want it to be deployed on my Railway account for Backend and Database.
      Better Auth for authentication, can start with email id and password. can
      use Resend. 

      I as admin and add a family member and give them a code to join. Can
      select which is easier. 

      We have tokenbuds.ai domain we can use.
    by: user
    at: 2026-11-21T00:11:26.460Z
  c2:
    body: >-
      Done, this is revision 2. Railway now runs the API server (TypeScript,
      Hono), the Postgres database and an always-on Buddy worker. Better Auth
      handles email and password. Resend sends verify and reset emails from
      mail.tokenbuds.ai. For joining I picked the easier path: you add a person
      and get a 6-digit code (or QR) that works once and expires in 24 hours.
      Kids and grandparents need no email or password. Grown-ups can add their
      own email later. Domains: buddy-api.tokenbuds.ai and buddy.tokenbuds.ai.
      One honest cost: without Convex we build live updates, timers and file
      storage ourselves. That adds roughly 3 to 4 weeks, so the first usable
      version lands in about 8 weeks. See "What changed in revision 2" at the
      top and the new open questions at the end. The first one is where DNS
      for tokenbuds.ai is managed.
    by: Claude
    at: "2026-11-21T00:15:58.000Z"
    re: c1
  c3:
    body: >-
      Done, this is revision 3. FamilyBuddy is now a self-hosted, open-source
      package: one Docker Compose file starts five separate parts (padlock,
      API, database, Buddy worker, local AI model) on your laptop, Railway, AWS,
      Hostinger or any server. The apps ask for your server address, then an
      invite code. The admin comes from .env, makes single-use invite codes,
      and can reset passwords or sign a device out. No automatic sign-out.
      Email is optional. AI is local only by default; cloud is an opt-in, per
      feature. New section 7 lists every place data can still leave your
      server. Honest cost: about 5 more weeks, first usable version in about
      10 weeks, the whole thing about 6 to 7 months part-time. Top open
      question: how phones reach a laptop install when you are away from home.
    by: Claude
    at: "2026-11-21T01:10:00.000Z"
    re: c1
  c4:
    body: >-
      Revision 3.1, from your chat message: cloud AI is now connected inside
      the app by the admin (new section 3.2.1), not in .env. Options: OpenAI
      key, ChatGPT plan (officially allowed for open-source self-hosted apps),
      Claude key, OpenRouter key, Sarvam key. A Claude subscription cannot be
      used: Anthropic only allows it in Claude's own apps since early 2026.
      Keys are kept scrambled in the database instead of a separate Vault
      program, which would be one more server to run. New Phase 0 proof:
      ChatGPT sign-in when the server is on Railway.
    by: Claude
    at: "2026-11-21T01:40:00.000Z"
  c5:
    body: >-
      Decided from your chat: two supported ways for phones to reach the
      server. Way A, home install plus the Tailscale app on every device (data
      never leaves the house). Way B, rented server or Railway with the AI
      model still at home. Section 2.9 updated, Phase 0 proof 7 now tests both,
      and open question 1 is now just which way your own install starts on.
    by: Claude
    at: "2026-11-21T02:00:00.000Z"
  c6:
    body: >-
      Decided: your own install starts on Railway (Way B), with the local AI
      model on your laptop. Phase 0 and Phase 1 run there first. Removed it from
      the open questions; the licence question is now number 1.
    by: Claude
    at: "2026-11-21T02:10:00.000Z"
  c7:
    body: >-
      Decided: the licence is AGPL-3.0. Anyone who changes the code and runs it
      for others must share their changes. Removed from the open questions.
    by: Claude
    at: "2026-11-21T02:15:00.000Z"
  c8:
    body: >-
      Decided: self-build for now. Your family installs through TestFlight;
      other families build the app themselves from the repo. No public App
      Store app and no shared notification relay until someone asks. Removed
      from the open questions.
    by: Claude
    at: "2026-11-21T02:20:00.000Z"
  c9:
    body: >-
      Decided: iPhone and iPad first, on your free Apple account; Android
      later, so Google Play and FCM are parked. Flagged the free-account limits
      (weekly re-install, no live notifications, no TestFlight) and made that
      open question 1.
    by: Claude
    at: "2026-11-22T00:05:00.000Z"
  c10:
    body: >-
      Decided: v1 is a home-screen web app. Same Expo code, built as a website
      that the server itself hands out. Open it in Safari, Add to Home Screen,
      done: no Apple account, nothing expires, notifications on iOS 16.4 or
      later. Mac uses the same web app in the Dock. Updated sections 2.1, 2.6,
      2.9, Phase 0 proof 6 and the Phase 2 risk. Native apps and Android later
      from the same code, roughly 2 to 3 extra weeks then (a guess).
    by: Claude
    at: "2026-11-22T00:20:00.000Z"
  c11:
    body: >-
      Added "Keeping the later switch to real apps easy" in section 2.1: one
      Expo codebase, phone-specific parts in small swap files, no web-only
      add-ons, every change also built in the iPhone Simulator (free, no Apple
      account), and the server stays the same. Switching later is about 2 to 3
      weeks (a guess), not a rewrite.
    by: Claude
    at: "2026-11-22T00:30:00.000Z"
