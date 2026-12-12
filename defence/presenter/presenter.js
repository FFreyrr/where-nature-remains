const byId = id => document.getElementById(id);
const storageKey = "where-nature-remains.notes.v1";
const url = new URL(location.href);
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
let paper = loadNotes();
let page = 1;
let remote;
let seenAt = -Infinity;
let projection = window.opener;

function readNotes(text) {
  const parsed = JSON.parse(text);
  if (parsed?.deck !== "where-nature-remains" ||
      !/^[a-f0-9]{12}$/.test(parsed.version ?? "") ||
      !Array.isArray(parsed.pages) || !parsed.pages.length ||
      parsed.pages.some(note => typeof note?.title !== "string" || typeof note.body !== "string" ||
        (note.cue !== undefined && typeof note.cue !== "string"))) {
    throw new Error("Invalid notes");
  }
  return parsed;
}

function loadNotes() {
  try {
    const text = localStorage.getItem(storageKey);
    return text ? readNotes(text) : null;
  } catch {
    return null;
  }
}

function fileStatus(message, error = false) {
  const feedback = byId("file-status");
  feedback.textContent = message;
  feedback.dataset.error = String(error);
  feedback.hidden = !message;
}

function render() {
  const count = remote?.count ?? paper?.pages.length ?? 0;
  const mismatch = paper && remote && (paper.version !== remote.version || paper.pages.length !== count);
  const note = mismatch ? null : paper?.pages[page - 1];
  const number = n => String(n).padStart(2, "0");
  byId("page-number").textContent = count ? number(page) + " / " + number(count) : number(page);
  byId("slide-title").textContent = note?.title ?? (remote ? "第 " + page + " 页" : "答辩讲稿");
  byId("slide-notes").textContent = note?.body ?? "";
  byId("slide-cue").textContent = note?.cue ?? "";
  byId("slide-cue").hidden = !note?.cue;
  const placeholder = byId("placeholder");
  placeholder.hidden = Boolean(note?.body || note?.cue);
  placeholder.textContent = mismatch ? "讲稿与当前投影版本不同，请导入对应版本的讲稿。" :
    note ? "这一页没有讲稿。" : "导入讲稿后，这里会显示当前投影页的小抄。";
  previous.disabled = page <= 1;
  next.disabled = page >= count;
}

function updateConnection() {
  const connected = performance.now() - seenAt < 6000;
  const label = connected ? "已与投影同步" : "等待投影连接";
  if (status.textContent !== label) status.textContent = label;
  status.dataset.connected = String(connected);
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
  const count = paper?.pages.length || remote?.count || 1;
  const target = Math.max(1, Math.min(page + direction, count));
  if (target === page) return;
  page = target;
  render();
  window.scrollTo(0, 0);
}

previous.addEventListener("click", () => step(-1));
next.addEventListener("click", () => step(1));

document.addEventListener("keydown", event => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.target.matches("input, textarea, [contenteditable]")) return;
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
    // The anchor still works when the browser blocks popup features.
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
  try {
    paper = readNotes(await selected.text());
  } catch {
    fileStatus("无法读取这份讲稿。请选择为本答辩准备的JSON文件。", true);
    return;
  }
  try {
    localStorage.setItem(storageKey, JSON.stringify(paper));
    fileStatus("讲稿已保存在此浏览器。");
  } catch {
    fileStatus("讲稿已导入此窗口。浏览器禁止本地存储，关闭后需重新导入。", true);
  }
  if (!remote) page = Math.min(page, paper.pages.length);
  render();
});

render();
