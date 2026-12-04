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
})();
