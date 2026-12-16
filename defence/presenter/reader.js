const get = id => document.getElementById(id);

// One request per slide. Online packs use the private notes key and fresh IVs.
// An exact text match keeps per-page edits from playing obsolete recordings.
async function loadClips(path, key, signal) {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error("Audio unavailable");
  let data = new Uint8Array(await response.arrayBuffer());
  if (key) data = new Uint8Array(await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: data.subarray(0, 12) }, key, data.subarray(12)));
  const split = data.indexOf(10);
  const entries = JSON.parse(new TextDecoder().decode(data.subarray(0, split)));
  let offset = split + 1;
  const clips = new Map();
  for (const [text, length] of entries) {
    const bytes = data.subarray(offset, offset + length);
    clips.set(text, new Blob([bytes], { type: "audio/mpeg" }));
    offset += length;
  }
  return clips;
}

function markEnglish(body, text) {
  const nodes = [];
  const fragment = document.createDocumentFragment();
  let english = !/^\s*(EN|English|英文|中文|ZH)\s*$/im.test(text);
  for (const line of text.split(/(\r?\n)/)) {
    const label = line.trim();
    if (/^(EN|English|英文|中文|ZH)$/i.test(label)) {
      english = /^(EN|English|英文)$/i.test(label);
      fragment.append(line);
    } else if (english && /[a-z]/i.test(line) && !/\p{Script=Han}/u.test(line)) {
      const sentences = line.split(/(?<=[.!?])(?=\s)/);
      for (const raw of sentences) {
        const sentence = raw.trim();
        if (!sentence) { fragment.append(raw); continue; }
        const el = document.createElement("span");
        el.className = "spoken-line";
        el.tabIndex = 0;
        el.setAttribute("role", "button");
        el.title = "单独朗读这一句";
        el.textContent = sentence;
        fragment.append(raw.slice(0, raw.indexOf(sentence)), el, raw.slice(raw.indexOf(sentence) + sentence.length));
        nodes.push(el);
      }
    } else fragment.append(line);
  }
  body.replaceChildren(fragment);
  return nodes;
}

export function createReader({ key, folder } = {}) {
  const bar = get("reader"), body = get("slide-notes");
  const mode = get("read-mode"), rate = get("read-rate"), hint = get("read-hint");
  const audio = new Audio();
  const synth = window.speechSynthesis;
  let lines = [], index = 0, state = "idle", serial = 0;
  let request, clips, objectURL, voice, timer, single;
  let lastPage, lastText;
  for (const choice of [rate, mode]) {
    try {
      const saved = localStorage.getItem("wnr." + choice.id);
      if (Array.from(choice.options).some(o => o.value === saved)) choice.value = saved;
    } catch {}
    choice.addEventListener("change", () => {
      try { localStorage.setItem("wnr." + choice.id, choice.value); } catch {}
    });
  }
  synth?.getVoices();

  function update(next, error = "") {
    state = next;
    const playing = state === "playing";
    const last = index === lines.length - 1;
    const label = {
      idle: mode.value === "page" ? "朗读本页" : "开始跟读",
      loading: "载入中…", playing: "暂停", paused: "继续",
      waiting: last ? "再读一遍" : "下一句", error: "重试"
    };
    get("read-label").textContent = label[state];
    get("read-symbol").setAttribute("d", playing ? "M5 3h3v14H5zM12 3h3v14h-3z" : "M5 3v14l12-7z");
    get("read-play").disabled = state === "loading";
    get("read-stop").hidden = state === "idle";
    get("read-prev").disabled = index === 0;
    get("read-next").disabled = last;
    get("read-count").textContent = (index + 1) + " / " + lines.length;
    hint.dataset.error = String(Boolean(error));
    hint.textContent = error || (state === "waiting" ? (last ? "本页已读完" : "轮到你了，点下一句继续") :
      mode.value === "line" ? "每句读完自动停" : "点英文可单句重听");
    lines.forEach((el, i) => {
      if (i === index && state !== "idle") el.setAttribute("aria-current", "true");
      else el.removeAttribute("aria-current");
    });
  }

  function clear() {
    serial++;
    clearTimeout(timer);
    audio.onended = audio.onerror = null;
    audio.pause();
    if (objectURL) {
      audio.removeAttribute("src");
      audio.load();
      URL.revokeObjectURL(objectURL);
      objectURL = null;
    }
    if (voice) {
      voice = null;
      synth.cancel();
      if (synth.paused) synth.resume();
    }
  }

  function reset() {
    clear();
    index = 0;
    update("idle");
  }

  function reveal() {
    const box = lines[index].getBoundingClientRect();
    const top = Math.max(0, bar.getBoundingClientRect().bottom) + 14;
    const bottom = document.querySelector(".navigation").getBoundingClientRect().top - 14;
    if (box.top < top || box.bottom > bottom) window.scrollBy(0, box.top - top);
  }

  function finish(run) {
    if (run !== serial) return;
    clear();
    if (single || mode.value === "line" || index + 1 === lines.length) {
      update("waiting");
      return;
    }
    timer = setTimeout(() => play(index + 1), 330);
    update("playing");
  }

  // Changed/new sentences stay on device. Never substitute a network voice.
  function localVoice(run) {
    if (serial !== run) return;
    const choices = synth?.getVoices().filter(v => v.localService && /^en\b/i.test(v.lang)) ?? [];
    const selected = choices.find(v => /Zira/i.test(v.name)) ?? choices.find(v => v.lang === "en-US") ?? choices[0];
    if (!selected) {
      update("error", "音频不可用，请重试或使用已安装英语语音的浏览器。");
      return;
    }
    voice = new SpeechSynthesisUtterance(lines[index].textContent);
    voice.voice = selected;
    voice.lang = selected.lang;
    voice.rate = Number(rate.value);
    voice.onend = () => finish(run);
    voice.onerror = () => {
      if (serial === run) update("error", "系统语音未能播放，请点重试。");
    };
    synth.speak(voice);
    update("playing");
  }

  async function resume(run) {
    try {
      await audio.play();
      if (serial === run && !audio.paused) update("playing");
    } catch {
      if (serial === run && state !== "paused") update("error", "播放被中断，请点重试。");
    }
  }

  async function play(position, once = false) {
    if (!lines[position]) return;
    clear();
    index = position;
    single = once;
    const run = serial;
    update("loading");
    reveal();
    const map = await clips;
    if (serial !== run) return;
    const clip = map?.get(lines[index].textContent);
    if (!clip) return localVoice(run);
    objectURL = URL.createObjectURL(clip);
    audio.src = objectURL;
    audio.playbackRate = Number(rate.value);
    audio.onended = () => finish(run);
    audio.onerror = () => {
      if (serial === run) update("error", "音频载入失败，请重试。");
    };
    await resume(run);
  }

  get("read-play").onclick = () => {
    if (state === "playing") {
      if (voice) synth.pause();
      else if (objectURL) audio.pause();
      else { clearTimeout(timer); update("waiting"); return; }
      update("paused");
    } else if (state === "paused") {
      if (voice) { synth.resume(); update("playing"); }
      else resume(serial);
    } else {
      if (state === "error") preload();
      play(state === "waiting" ? (index + 1) % lines.length : index);
    }
  };
  get("read-stop").onclick = reset;
  get("read-prev").onclick = () => play(index - 1);
  get("read-next").onclick = () => play(index + 1);
  get("read-again").onclick = () => play(index, true);
  rate.addEventListener("change", () => {
    audio.playbackRate = Number(rate.value);
    if (voice && state === "playing") play(index, single);
  });
  mode.addEventListener("change", () => {
    if (state === "playing" && !voice && !objectURL) { clearTimeout(timer); update("waiting"); }
    else if (state !== "error") update(state);
  });
  body.addEventListener("click", e => {
    const i = lines.indexOf(e.target);
    if (i !== -1 && window.getSelection()?.isCollapsed !== false) play(i, true);
  });
  body.addEventListener("keydown", e => {
    if ((e.key === "Enter" || e.key === " ") && lines.includes(e.target)) {
      e.preventDefault();
      e.stopPropagation();
      play(lines.indexOf(e.target), true);
    }
  });
  window.addEventListener("pagehide", reset);

  function preload() {
    request?.abort();
    request = new AbortController();
    clips = null;
    if (!folder || !lines.length) return;
    const controller = request;
    const timeout = setTimeout(() => controller.abort(), 12000);
    clips = loadClips(folder + "/" + lastPage + ".bin", key, controller.signal)
      .catch(() => null).finally(() => clearTimeout(timeout));
  }
  return (page, text) => {
    if (lastPage === page && lastText === text) return;
    lastPage = page;
    lastText = text;
    clear();
    index = 0;
    lines = markEnglish(body, text);
    bar.hidden = !lines.length;
    if (lines.length) update("idle");
    preload();
  };
}
