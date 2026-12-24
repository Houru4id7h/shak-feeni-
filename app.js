// المحرك المشترك: الحسابات وقاعدة البيانات. ما تحتاج تعدل عليه.
const $ = (id) => document.getElementById(id);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const levelOf = (xp) => Math.floor((xp || 0) / 10) + 1;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function avatar(user, size = 40) {
  const photo = user && user.photo;
  let node;
  if (photo && photo.startsWith("data:image/")) {
    node = el("img", "avatar");
    node.src = photo;
    node.alt = "";
  } else node = el("span", "avatar", ((user && user.name) || "؟").charAt(0));
  node.style.width = node.style.height = size + "px";
  return node;
}

function toast(message) {
  const node = el("div", "toast", message);
  document.body.append(node);
  setTimeout(() => node.remove(), 2800);
}

const online = !!FIREBASE_CONFIG;
let db, auth, now;

if (online) {
  firebase.initializeApp(FIREBASE_CONFIG);
  const ref = (path) => firebase.database().ref(path);
  let offset = 0;
  ref(".info/serverTimeOffset").on("value", (s) => (offset = s.val() || 0));
  now = () => Date.now() + offset;
  db = {
    get: async (path) => (await ref(path).get()).val(),
    update: (changes) => firebase.database().ref().update(changes),
    watch: (path, cb) => {
      const handler = ref(path).on("value", (s) => cb(s.val()), () => toast("ما عندك صلاحية، راجع Rules"));
      return () => ref(path).off("value", handler);
    }
  };
  const email = (username) => username + "@shakfeeni.app";
  auth = {
    signup: (u, p) => firebase.auth().createUserWithEmailAndPassword(email(u), p),
    login: (u, p) => firebase.auth().signInWithEmailAndPassword(email(u), p),
    logout: () => firebase.auth().signOut(),
    current: () => new Promise((resolve) => {
      const stop = firebase.auth().onAuthStateChanged((user) => {
        stop();
        resolve(user ? { uid: user.uid, username: user.email.split("@")[0] } : null);
      });
    })
  };
} else {
  now = () => Date.now();
  const read = () => JSON.parse(localStorage.getItem("bw_db") || "{}");
  const at = (root, path) => path.split("/").reduce((n, k) => (n ? n[k] : undefined), root) ?? null;
  const watchers = new Set();
  const notify = () => setTimeout(() => watchers.forEach((run) => run()), 0);
  addEventListener("storage", notify);
  db = {
    get: async (path) => at(read(), path),
    update: async (changes) => {
      const root = read();
      for (const [path, value] of Object.entries(changes)) {
        const keys = path.split("/");
        const last = keys.pop();
        const node = keys.reduce((n, k) => (n[k] = n[k] || {}), root);
        if (value === null) delete node[last];
        else node[last] = value;
      }
      localStorage.setItem("bw_db", JSON.stringify(root));
      notify();
    },
    watch: (path, cb) => {
      let before;
      const run = () => {
        const value = at(read(), path);
        const text = JSON.stringify(value);
        if (text !== before) { before = text; cb(value); }
      };
      watchers.add(run);
      run();
      return () => watchers.delete(run);
    }
  };
  const accounts = () => JSON.parse(localStorage.getItem("bw_auth") || "{}");
  const remember = (uid, username) => sessionStorage.setItem("bw_user", JSON.stringify({ uid, username }));
  auth = {
    signup: async (u, p) => {
      const all = accounts();
      if (all[u]) throw new Error("taken");
      all[u] = { uid: "u" + Math.random().toString(36).slice(2, 10), pass: p };
      localStorage.setItem("bw_auth", JSON.stringify(all));
      remember(all[u].uid, u);
    },
    login: async (u, p) => {
      const account = accounts()[u];
      if (!account || account.pass !== p) throw new Error("wrong");
      remember(account.uid, u);
    },
    logout: async () => sessionStorage.removeItem("bw_user"),
    current: async () => JSON.parse(sessionStorage.getItem("bw_user") || "null")
  };
}

async function loadUser() {
  const user = await auth.current();
  if (!user) return null;
  let profile = await db.get("users/" + user.uid);
  if (!profile || !profile.username) {
    profile = { username: user.username, name: user.username, photo: "", xp: 0 };
    await db.update({ ["users/" + user.uid]: profile });
    await db.update({ ["usernames/" + user.username]: user.uid }).catch(() => {});
  }
  return { uid: user.uid, profile };
}

async function requireUser() {
  const me = await loadUser();
  if (me) return me;
  const page = location.pathname.split("/").pop() + location.search;
  location.replace("account.html?next=" + encodeURIComponent(page));
  return new Promise(() => {});
}

// ===== دخول قوقل =====
if (online) {
  const oldCurrent = auth.current;
  auth.current = async () => {
    const user = await oldCurrent();
    const account = firebase.auth().currentUser;
    if (user && account.providerData[0].providerId === "google.com")
      user.username = "g_" + account.uid.slice(0, 10).toLowerCase();
    return user;
  };
  const guest = document.getElementById("guest");
  if (guest) {
    const button = el("button", "ghost", "الدخول بحساب قوقل");
    button.style.marginTop = "10px";
    button.onclick = async () => {
      try {
        const result = await firebase.auth().signInWithPopup(new firebase.auth.GoogleAuthProvider());
        const me = await loadUser();
        if (me.profile.name === me.profile.username && result.user.displayName)
          await db.update({ ["users/" + me.uid + "/name"]: result.user.displayName.slice(0, 20) });
        const next = new URLSearchParams(location.search).get("next") || "";
        if (next.startsWith("room.html")) location.replace(next);
        else location.reload();
      } catch (e) {
        toast("ما تم الدخول: " + (e.code || e.message));
      }
    };
    guest.append(button);
  }
}
