// The defence entry and the full thesis share this viewer.
(() => {
  const file = new URLSearchParams(location.search).get("file");
  if (!file) return;
  const requested = new URL(file, location.href);
  const defence = new URL("../../defence/Where-Nature-Remains-Defence.pdf", location.href);
  if (requested.origin !== defence.origin || requested.pathname !== defence.pathname) return;

  const download = document.getElementById("thesisDownload");
  download.href = requested.href;
  download.download = "Where-Nature-Remains-Defence.pdf";
  document.title = "Where Nature Remains — Thesis Defence";
  document.getElementById("previous").parentElement.classList.remove("hiddenSmallView");
  const clips = new Map([[9, 'pompeii'], [11, 'concordia'], [13, 'yingxian'], [15, 'hanging-temple']]);
  const showGifs = new URLSearchParams(location.search).get('motion') === 'gif';
  let active;
  function updateFilm() {
    const app = window.PDFViewerApplication;
    const page = app?.page;
    const casePage = app?.pdfDocument?.numPages === 22 ? page - 2 : page;
    const slug = clips.get(casePage);
    const view = slug && app.pdfViewer.getPageView(page - 1);
    const target = view?.renderingState === 3 && view.div;
    if (active && (!target || active.parentNode !== target || !active.isConnected)) {
      if (active instanceof HTMLVideoElement) {
        active.pause();
        active.removeAttribute("src");
        active.load();
      }
      active.remove();
      active = undefined;
    }
    if (!target || !target.isConnected || active) return;
    const mediaVersion = slug === 'pompeii' ? 'palace-fast-start' : '58fb55b79fb5';
    if (showGifs) {
      const image = new Image();
      image.className = 'case-film';
      image.alt = '';
      image.src = new URL('gif/' + slug + '.gif' + '?v=' + mediaVersion, defence).href;
      target.append(image);
      active = image;
      return;
    }
    const video = document.createElement('video');
    video.className = 'case-film';
    video.setAttribute('aria-hidden', 'true');
    video.muted = true;
    video.playsInline = true;
    video.loop = true;
    video.src = new URL(slug + '.mp4' + '?v=' + mediaVersion, defence).href;
    target.append(video);
    active = video;
    video.play().catch(() => video.remove());
  }
  async function connect() {
    const app = window.PDFViewerApplication;
    if (!app) return;
    await app.initializedPromise;
    app.eventBus.on('pagechanging', updateFilm);
    app.eventBus.on('pagerendered', updateFilm);
    updateFilm();
  }
  if (window.PDFViewerApplication) connect();
  else document.addEventListener('webviewerloaded', connect, { once: true });

})();
