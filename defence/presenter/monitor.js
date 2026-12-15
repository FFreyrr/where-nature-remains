export function createMonitor(channel) {
  const canvas = document.getElementById("preview-canvas");
  const ctx = canvas.getContext("2d");
  const message = document.getElementById("preview-message");
  let page, version, linked, timer, pdf;
  let generation = 0;

  function requestFrame() {
    clearTimeout(timer);
    if (!linked || !page || document.hidden) return;
    channel.postMessage({ type: "preview", page });
    timer = setTimeout(requestFrame, 400);
  }
  document.addEventListener("visibilitychange", requestFrame);
  channel.addEventListener("message", async ({ data }) => {
    if (!linked || data?.type !== "frame" || data.page !== page || !(data.blob instanceof Blob)) return;
    const token = generation;
    const bitmap = await createImageBitmap(data.blob);
    if (token === generation) {
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      message.hidden = true;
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
    clearTimeout(timer);
    generation++;
    page = number;
    version = deckVersion;
    linked = connected;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    message.hidden = false;
    message.textContent = page ? "载入中…" : "等待同步…";
    if (!page) return;
    if (linked) requestFrame();
    else timer = setTimeout(renderStill, 850, generation);
  }
  return { update };
}
