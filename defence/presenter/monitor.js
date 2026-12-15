export function createMonitor(channel) {
  const preview = document.getElementById("preview");
  const canvas = document.getElementById("preview-canvas");
  const ctx = canvas.getContext("2d");
  const dot = document.getElementById("preview-dot");
  const hint = document.getElementById("preview-hint");
  const message = document.getElementById("preview-message");
  const resize = document.getElementById("resize-preview");
  let page, version, linked, timer, pdf, heartbeat, position;
  let generation = 0;

  function sendPointer() {
    channel.postMessage({ type: "pointer", page, ...position });
  }
  function hidePointer() {
    if (!position) return;
    clearInterval(heartbeat);
    position = undefined;
    dot.hidden = true;
    sendPointer();
  }
  function point(event) {
    if (!preview.classList.contains("live")) return;
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return hidePointer();
    if (!position) heartbeat = setInterval(sendPointer, 700);
    position = { x, y };
    dot.style.left = x * 100 + "%";
    dot.style.top = y * 100 + "%";
    dot.hidden = false;
    sendPointer();
  }
  preview.addEventListener("pointermove", point);
  preview.addEventListener("pointerdown", point);
  preview.addEventListener("pointerup", event => {
    if (event.pointerType !== "mouse") hidePointer();
  });
  preview.addEventListener("pointerleave", hidePointer);
  preview.addEventListener("pointercancel", hidePointer);
  window.addEventListener("blur", hidePointer);
  window.addEventListener("pagehide", hidePointer);
  window.addEventListener("resize", hidePointer);
  window.addEventListener("scroll", hidePointer, { passive: true });
  resize.addEventListener("click", () => {
    const expanded = document.querySelector(".script").classList.toggle("expanded");
    resize.setAttribute("aria-pressed", String(expanded));
    resize.title = expanded ? "缩小预览" : "放大预览";
    resize.setAttribute("aria-label", resize.title);
  });

  function requestFrame() {
    clearTimeout(timer);
    if (!linked || !page || document.hidden) return;
    channel.postMessage({ type: "preview", page });
    timer = setTimeout(requestFrame, 400);
  }
  document.addEventListener("visibilitychange", () => {
    hidePointer();
    requestFrame();
  });
  channel.addEventListener("message", async ({ data }) => {
    if (!linked || data?.type !== "frame" || data.page !== page || !(data.blob instanceof Blob)) return;
    const token = generation;
    const bitmap = await createImageBitmap(data.blob);
    if (token === generation) {
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      message.hidden = true;
      preview.classList.add("live");
      hint.textContent = "悬停显示激光笔";
      clearTimeout(timer);
      if (data.film || data.teaser) timer = setTimeout(requestFrame, data.film ? 90 : 450);
    }
    bitmap.close();
  });

  // Standalone rehearsal has no viewer to supply a frame.
  async function renderStill(token) {
    try {
      if (!pdf) {
        const lib = await import("../../pdfjs/build/pdf.mjs");
        if (generation !== token) return;
        lib.GlobalWorkerOptions.workerSrc = new URL("../../pdfjs/build/pdf.worker.mjs", location.href).href;
        pdf = lib.getDocument({ url: "../Where-Nature-Remains-Defence.pdf?v=" + version }).promise;
      }
      const doc = await pdf;
      if (generation !== token) return;
      const slide = await doc.getPage(page);
      if (generation !== token) return;
      const buffer = document.createElement("canvas");
      buffer.width = canvas.width;
      buffer.height = canvas.height;
      const viewport = slide.getViewport({ scale: canvas.width / slide.getViewport({ scale: 1 }).width });
      await slide.render({ canvas: buffer, viewport }).promise;
      if (generation !== token) return;
      ctx.drawImage(buffer, 0, 0);
      message.hidden = true;
    } catch (error) {
      console.warn("Slide preview unavailable", error);
      if (generation === token) message.textContent = "请打开投影查看预览";
    }
  }

  function update(number, deckVersion, connected) {
    if (page === number && version === deckVersion && linked === connected) return;
    hidePointer();
    clearTimeout(timer);
    generation++;
    page = number;
    version = deckVersion;
    linked = connected;
    preview.classList.remove("live");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    message.hidden = false;
    message.textContent = page ? "正在载入预览…" : "等待同步…";
    hint.textContent = linked ? "当前投影" : "连接投影后可指示";
    if (!page) return;
    if (linked) requestFrame();
    else timer = setTimeout(renderStill, 850, generation);
  }
  return { update };
}
