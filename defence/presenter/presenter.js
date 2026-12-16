import { createReader } from "./reader.js?v=read-1216a";
import { createMonitor } from "./monitor.js?v=compact-2";

const byId = id => document.getElementById(id);
const url = new URL(location.href);
const token = new URLSearchParams(url.hash.slice(1)).get("notes");
let scope = "";
let linkedNotes = null;
let recordings;
if (token !== null) {
  // Only the fragment carries the key. The audience URL never includes it.
  try {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error("Invalid link");
    byId("placeholder").textContent = "正在读取讲稿…";
    const bytes = Uint8Array.from(atob(token.replace(/-/g, "+").replace(/_/g, "/") + "="), c => c.charCodeAt(0));
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const id = Array.from(hash.slice(0, 16), v => v.toString(16).padStart(2, "0")).join("");
    const response = await fetch("./" + id + ".bin");
    if (!response.ok) throw new Error("Missing file");
    const payload = new Uint8Array(await response.arrayBuffer());
    const key = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["decrypt"]);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: payload.slice(0, 12) }, key, payload.slice(12));
    linkedNotes = readNotes(new TextDecoder().decode(plain));
    scope = "." + id;
    recordings = { key, folder: "./voice-" + id };
  } catch {
    scope = ".unavailable." + crypto.randomUUID();
    fileStatus("讲稿载入失败，请重新打开完整链接或导入讲稿文件。", true);
  }
}
const storageKey = "where-nature-remains.notes.v2" + scope;
const legacyKey = "where-nature-remains.notes.v1";
const noteKey = id => "where-nature-remains.note." + id + scope;
const linkedSession = url.searchParams.get("sync");
const session = /^[a-f0-9-]{36}$/.test(linkedSession ?? "") ? linkedSession : crypto.randomUUID();

if (session !== linkedSession) {
  url.searchParams.set("sync", session);
  history.replaceState(null, "", url);
}

const channel = new BroadcastChannel("where-nature-remains.defence." + session);
const launch = byId("projection");
const file = byId("notes-file");
const previous = byId("previous-slide");
const next = byId("next-slide");
const status = byId("connection");
const edit = byId("edit-note");
const form = byId("note-editor");
const bodyField = byId("note-body");
const cueField = byId("note-cue");
const download = byId("download-notes");
const drafts = new Map();
const unsyncedSaves = new Map();
let paper = loadNotes() ?? linkedNotes;
let editsForSlide;
let deck;
let manifestFailed = false;
let page = 1;
let remote;
let seenAt = -Infinity;
let projection = window.opener;
const monitor = createMonitor(channel);
const readAloud = createReader(recordings);

function readNotes(text) {
  const parsed = JSON.parse(text);
  if (parsed?.deck !== "where-nature-remains" ||
      !/^[a-f0-9]{12}$/.test(parsed.version ?? "") ||
      !Array.isArray(parsed.pages) || !parsed.pages.length ||
      parsed.pages.some(note => typeof note?.title !== "string" || typeof note.body !== "string" ||
        (note.id !== undefined && !/^\d+:\d+$/.test(note.id)) ||
        (note.cue !== undefined && typeof note.cue !== "string"))) {
    throw new Error("Invalid notes");
  }
  return parsed;
}

function loadNotes() {
  for (const key of (scope ? [storageKey] : [storageKey, legacyKey])) {
    try {
      const text = localStorage.getItem(key);
      if (text) return readNotes(text);
    } catch {
      // An unavailable or malformed entry does not prevent importing a file.
    }
  }
  return null;
}

function findImported(id) {
  if (!paper || !deck) return null;
  const keyedNote = paper.pages.find(note => note.id === id);
  if (keyedNote) return keyedNote;
  const order = paper.version === deck.version ? deck.slides.map(slide => slide.id) :
    paper.version === deck.previous?.version ? deck.previous.ids : [];
  return paper.pages[order.indexOf(id)] ?? null;
}

function noteFor(id) {
  if (unsyncedSaves.has(id)) return unsyncedSaves.get(id);
  try {
    const saved = JSON.parse(localStorage.getItem(noteKey(id)) ?? "null");
    if (typeof saved?.body === "string" && typeof saved?.cue === "string") return saved;
  } catch {
    // Imported notes remain available when local storage is unavailable.
  }
  const imported = findImported(id);
  const cue = imported?.cue ?? "";
  const duration = deck?.slides.find(slide => slide.id === id)?.videoDuration;
  const standardCue = !cue || /^视频约\d+秒。$/.test(cue);
  return {
    body: imported?.body ?? "",
    cue: Number.isFinite(duration) && standardCue ? "视频约" + Math.round(duration) + "秒。" : cue,
  };
}

function fileStatus(message, error = false) {
  const feedback = byId("file-status");
  feedback.textContent = message;
  feedback.dataset.error = String(error);
  feedback.hidden = !message;
}

function slideAtCurrentPage() {
  if (!deck || (remote && (remote.count !== deck.slides.length || remote.version !== deck.version))) return null;
  return deck.slides[page - 1] ?? null;
}

function leaveEditor(keepDraft) {
  if (!editsForSlide) return;
  const id = editsForSlide;
  editsForSlide = undefined;
  const saved = noteFor(id);
  if (keepDraft && (bodyField.value !== saved.body || cueField.value !== saved.cue)) {
    drafts.set(id, { body: bodyField.value, cue: cueField.value });
    fileStatus("刚才一页的草稿已暂留。回到该页可继续编辑并保存。");
  } else {
    drafts.delete(id);
  }
}

function render() {
  const count = remote?.count ?? deck?.slides.length ?? paper?.pages.length ?? 0;
  const slide = slideAtCurrentPage();
  if (editsForSlide && editsForSlide !== slide?.id) leaveEditor(true);
  const editing = Boolean(editsForSlide);
  monitor.update(slide && page, deck?.version, status.dataset.connected === "true" && remote?.monitor === true);
  const note = slide ? noteFor(slide.id) : null;
  const number = n => String(n).padStart(2, "0");
  byId("page-number").textContent = count ? number(page) + " / " + number(count) : number(page);
  byId("slide-title").textContent = slide?.title ?? (remote ? "第 " + page + " 页" : "答辩讲稿");
  const readBody = byId("slide-notes");
  const readCue = byId("slide-cue");
  readAloud(slide && !editing ? page : null, editing ? "" : note?.body ?? "");
  readBody.hidden = editing;
  readCue.textContent = note?.cue ?? "";
  readCue.hidden = editing || !note?.cue;
  const placeholder = byId("placeholder");
  placeholder.hidden = editing || Boolean(note?.body || note?.cue);
  placeholder.textContent = manifestFailed ? "暂时无法读取页序，请刷新讲稿窗口。" :
    !deck ? "正在读取答辩页序…" :
    !slide ? "投影页序和讲稿窗口不同，请刷新投影窗口。" :
    "这一页还没有讲稿。可直接编辑本页，也可以导入讲稿。";
  form.hidden = !editing;
  edit.hidden = editing;
  edit.disabled = !slide;
  edit.textContent = slide && drafts.has(slide.id) ? "继续编辑草稿" : "编辑本页";
  download.disabled = !deck;
  previous.disabled = page <= 1;
  next.disabled = page >= count;
}

fetch("../slides.json?v=9364c0c0687c").then(response => {
  if (!response.ok) throw new Error("Deck unavailable");
  return response.json();
}).then(manifest => {
  if (!Array.isArray(manifest?.slides) || !manifest.slides.length) throw new Error("Missing slides");
  deck = manifest;
  if (!remote) page = Math.min(page, deck.slides.length);
  render();
}).catch(() => {
  manifestFailed = true;
  render();
});

edit.addEventListener("click", () => {
  const slide = slideAtCurrentPage();
  if (!slide) return;
  const current = drafts.get(slide.id) ?? noteFor(slide.id);
  editsForSlide = slide.id;
  bodyField.value = current.body;
  cueField.value = current.cue;
  fileStatus("");
  render();
  bodyField.focus();
});

form.addEventListener("submit", event => {
  event.preventDefault();
  if (!editsForSlide) return;
  const id = editsForSlide;
  const updated = { body: bodyField.value, cue: cueField.value };
  try {
    localStorage.setItem(noteKey(id), JSON.stringify(updated));
    unsyncedSaves.delete(id);
    fileStatus("本页讲稿已保存。");
  } catch {
    unsyncedSaves.set(id, updated);
    fileStatus("本页已保留在此窗口，浏览器无法写入本地存储。可以导出讲稿备份。", true);
  }
  leaveEditor(false);
  render();
  edit.focus();
});

byId("cancel-edit").addEventListener("click", () => {
  leaveEditor(false);
  render();
  edit.focus();
});

form.addEventListener("keydown", event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    form.requestSubmit();
  }
});

download.addEventListener("click", () => {
  if (!deck) return;
  const pages = deck.slides.map(({id, title}) => ({ id, title, ...noteFor(id) }));
  const data = JSON.stringify({ deck: "where-nature-remains", version: deck.version, pages }, null, 2);
  const objectUrl = URL.createObjectURL(new Blob([data], { type: "application/json;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = "Where Nature Remains - 网页答辩讲稿.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
});

function updateConnection() {
  const connected = performance.now() - seenAt < 6000;
  const label = connected ? "已与投影同步" : "等待投影连接";
  if (status.textContent !== label) status.textContent = label;
  status.dataset.connected = String(connected);
  monitor.update(slideAtCurrentPage() && page, deck?.version, connected && remote.monitor === true);
}

channel.addEventListener("message", ({ data }) => {
  if (data?.type !== "state" || !Number.isInteger(data.page) || !Number.isInteger(data.count) ||
      data.page < 1 || data.page > data.count) return;
  const changedPage = page !== data.page;
  const changedDeck = remote?.count !== data.count || remote?.version !== data.version;
  remote = data;
  page = data.page;
  seenAt = performance.now();
  updateConnection();
  if (changedPage || changedDeck) render();
  if (changedPage) window.scrollTo(0, 0);
});

function askForPage() {
  channel.postMessage({ type: "hello" });
  updateConnection();
}

askForPage();
setInterval(askForPage, 2000);

function step(direction) {
  if (performance.now() - seenAt < 6000) {
    channel.postMessage({ type: "step", direction });
    return;
  }
  const count = deck?.slides.length || paper?.pages.length || remote?.count || 1;
  const target = Math.max(1, Math.min(page + direction, count));
  if (target === page) return;
  page = target;
  render();
  window.scrollTo(0, 0);
}

previous.addEventListener("click", () => step(-1));
next.addEventListener("click", () => step(1));

document.addEventListener("keydown", event => {
  if (!(event.target instanceof Element) || event.altKey || event.ctrlKey || event.metaKey ||
      event.target.matches("input, textarea, select, [contenteditable]")) return;
  if (event.key === " " && event.target.closest("button, a, label")) return;
  const direction = { ArrowLeft: -1, PageUp: -1, ArrowRight: 1, PageDown: 1, " ": 1 }[event.key];
  if (!direction) return;
  event.preventDefault();
  step(direction);
});

const target = new URL("../", url);
target.searchParams.set("sync", session);
target.searchParams.set("audience", "1");
launch.href = target;
launch.target = "where-nature-remains-audience-" + session;
launch.addEventListener("click", event => {
  target.searchParams.set("page", page);
  launch.href = target;
  if (!projection || projection.closed) {
    projection = window.open(launch.href, launch.target, "popup,width=1280,height=850");
  }
  if (projection) {
    event.preventDefault();
    projection.focus();
  }
});

document.querySelector('label[for="notes-file"]').addEventListener("keydown", event => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    file.click();
  }
});
file.addEventListener("change", async () => {
  if (!file.files[0]) return;
  const selected = file.files[0];
  file.value = "";
  let incoming;
  try {
    incoming = readNotes(await selected.text());
    if (deck && incoming.version !== deck.version && incoming.version !== deck.previous?.version &&
        !incoming.pages.some(note => deck.slides.some(slide => slide.id === note.id))) {
      throw new Error("Notes do not match this deck");
    }
  } catch {
    fileStatus("无法读取这份讲稿。请选择为本答辩准备的JSON文件。", true);
    return;
  }
  paper = incoming;
  try {
    localStorage.setItem(storageKey, JSON.stringify(paper));
    fileStatus("讲稿已导入。你已保存的逐页修改会保留。");
  } catch {
    fileStatus("讲稿已导入此窗口。浏览器禁止本地存储，关闭后需重新导入。", true);
  }
  if (!remote) page = Math.min(page, deck?.slides.length ?? paper.pages.length);
  render();
});

render();
