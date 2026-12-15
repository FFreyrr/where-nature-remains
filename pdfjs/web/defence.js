// The defence entry and the full thesis share this viewer.
(() => {
  const params = new URLSearchParams(location.search);
  const file = params.get("file");
  if (!file) return;
  const requested = new URL(file, location.href);
  const defence = new URL("../../defence/Where-Nature-Remains-Defence.pdf", location.href);
  if (requested.origin !== defence.origin || requested.pathname !== defence.pathname) return;

  const download = document.getElementById("thesisDownload");
  download.href = requested.href;
  download.download = "Where-Nature-Remains-Defence.pdf";
  document.title = "Where Nature Remains — Thesis Defence";
  document.getElementById("previous").parentElement.classList.remove("hiddenSmallView");
  const originalClips = new Map([[9, "pompeii"], [11, "concordia"], [13, "yingxian"], [15, "hanging-temple"]]);
  const clipsWithHighlights = new Map([
    [9, "pompeii"],
    [10, "pompeii-highlights"],
    [12, "concordia"],
    [14, "yingxian"],
    [16, "hanging-temple"],
  ]);
  const clipVersions = new Map([
    ["pompeii-highlights", "pompeii-1108-1"],
    ["hanging-temple", "hanging-1215-1"],
    ["vr-playback", "vr-playback-1215-1"],
    ["concordia", "full-cases-1"],
    ["yingxian", "full-cases-1"],
  ]);
  const showGifs = params.get("motion") === "gif";
  const manifestUrl = new URL("../../defence/slides.json", location.href);
  const requestedVersion = requested.searchParams.get("v");
  if (requestedVersion) manifestUrl.searchParams.set("v", requestedVersion);
  let currentDeck;
  let figmaClips;

  fetch(manifestUrl).then(response => {
    if (!response.ok) return null;
    return response.json();
  }).then(deck => {
    if (!Array.isArray(deck?.slides)) return;
    currentDeck = deck;
    figmaClips = new Map(deck.slides.flatMap((slide, index) =>
      /^[a-z-]+$/.test(slide.video ?? "") ? [[index + 1, slide.video]] : []));
    updateFilm();
  }).catch(() => {});

  function figmaDeckIsOpen(app) {
    return Boolean(currentDeck && currentDeck.slides.length === app.pdfDocument?.numPages);
  }
  let active;
  let prepared;

  function prepare(slug, withHeader) {
    if (prepared?.dataset.slug === slug) return;
    if (prepared) {
      prepared.removeAttribute("src");
      prepared.load();
      prepared = undefined;
    }
    if (!slug) return;
    const video = document.createElement("video");
    video.dataset.slug = slug;
    video.className = withHeader ? "case-film figma-film" : "case-film";
    video.preload = "auto";
    video.defaultMuted = video.muted = true;
    video.playsInline = true;
    video.controls = slug === "vr-playback";
    video.loop = !video.controls;
    video.setAttribute("aria-label", slug.replace(/-/g, " ") + " animation");
    const version = clipVersions.get(slug) ?? "stream-1";
    video.src = new URL(slug + ".mp4?v=" + version, defence).href;
    prepared = video;
    video.load();
  }

  function updateFilm() {
    const app = window.PDFViewerApplication;
    if (!app?.pdfDocument) return;
    const page = app.page;
    const withHeader = figmaDeckIsOpen(app);
    const legacyPages = app.pdfDocument.numPages;
    const casePage = withHeader ? page : legacyPages >= 22 ? page - 2 : page;
    const clips = withHeader ? figmaClips :
      legacyPages === 24 ? clipsWithHighlights : legacyPages < 24 ? originalClips : null;
    if (!clips) return;
    const slug = clips.get(casePage);
    const view = slug && app.pdfViewer.getPageView(page - 1);
    const target = view?.renderingState === 3 && view.div;
    if (active && (active.dataset.slug !== slug || !active.isConnected)) {
      if (active instanceof HTMLVideoElement) {
        active.pause();
        active.removeAttribute("src");
        active.load();
      }
      active.remove();
      active = undefined;
    }
    if (!slug) {
      if (!showGifs && !navigator.connection?.saveData) {
        const next = Array.from(clips).find(([number]) => number > casePage);
        prepare(next?.[1], withHeader);
      }
      return;
    }
    if (active) return;
    if (!showGifs) prepare(slug, withHeader);
    if (!target?.isConnected) return;
    if (showGifs) {
      const image = new Image();
      image.className = withHeader ? "case-film figma-film" : "case-film";
      image.dataset.slug = slug;
      image.alt = "";
      const version = clipVersions.get(slug) ??
        (slug === "pompeii" ? "palace-fast-start" : "58fb55b79fb5");
      image.src = new URL("gif/" + slug + ".gif?v=" + version, defence).href;
      target.append(image);
      active = image;
      return;
    }
    const video = prepared;
    prepared = undefined;
    active = video;
    target.append(video);
    video.play().catch(() => {
      if (active !== video) return;
      video.controls = true;
      video.style.pointerEvents = "auto";
    });
  }
  function connectPresenter(app) {
    if (typeof BroadcastChannel !== "function" || !crypto.randomUUID) return;
    let session = params.get("sync");
    if (!/^[a-f0-9-]{36}$/.test(session ?? "")) session = null;

    let channel;
    const sendPage = () => {
      if (!channel || !app.pdfDocument) return;
      channel.postMessage({
        type: "state",
        page: app.page,
        count: app.pdfDocument.numPages,
        version: figmaDeckIsOpen(app) ? currentDeck.version : requestedVersion,
      });
    };

    function join(id) {
      channel = new BroadcastChannel("where-nature-remains.defence." + id);
      channel.addEventListener("message", ({ data }) => {
        if (data?.type === "hello") {
          sendPage();
        } else if (data?.type === "step" && (data.direction === 1 || data.direction === -1) && app.pdfDocument) {
          const page = Math.max(1, Math.min(app.page + data.direction, app.pdfDocument.numPages));
          if (page !== app.page) app.page = page;
        }
      });
      sendPage();
    }

    if (session) join(session);
    app.eventBus.on("pagechanging", sendPage);
    app.eventBus.on("pagesinit", sendPage);

    if (session && params.get("audience") === "1") {
      if (!app.supportsFullscreen) return;
      const fullscreen = document.createElement("button");
      fullscreen.type = "button";
      fullscreen.className = "toolbarButton defence-window-button";
      fullscreen.textContent = "全屏";
      fullscreen.title = "全屏投影";
      fullscreen.addEventListener("click", () => app.requestPresentationMode());
      download.before(fullscreen);
      return;
    }

    const speaker = document.createElement("a");
    speaker.id = "openDefencePresenter";
    speaker.className = "toolbarButton defence-window-button";
    speaker.textContent = "讲稿";
    speaker.title = "打开同步讲稿窗口";
    speaker.href = new URL("../../defence/presenter/", location.href);
    speaker.target = "_blank";
    speaker.addEventListener("click", event => {
      if (!session) {
        session = crypto.randomUUID();
        const linkedViewer = new URL(location.href);
        linkedViewer.searchParams.set("sync", session);
        history.replaceState(history.state, "", linkedViewer);
        join(session);
      }
      const presenter = new URL(speaker.href);
      presenter.searchParams.set("sync", session);
      speaker.href = presenter;
      speaker.target = "where-nature-remains-speaker-" + session;
      const popup = window.open(speaker.href, speaker.target, "popup,width=840,height=860");
      if (popup) {
        event.preventDefault();
        popup.focus();
      }
    });
    download.before(speaker);
  }

  async function connect() {
    const app = window.PDFViewerApplication;
    if (!app) return;
    await app.initializedPromise;
    connectPresenter(app);
    app.eventBus.on("pagechanging", updateFilm);
    app.eventBus.on("pagerendered", updateFilm);
    updateFilm();
  }
  if (window.PDFViewerApplication) connect();
  else document.addEventListener("webviewerloaded", connect, { once: true });
})();
