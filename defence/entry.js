const destination = new URL(document.getElementById("defenceViewer").href);
const entry = new URL(location.href);
const session = entry.searchParams.get("sync");

if (/^[a-f0-9-]{36}$/.test(session ?? "")) {
  destination.searchParams.set("sync", session);
  if (entry.searchParams.get("audience") === "1") {
    destination.searchParams.set("audience", "1");
  }
}

const page = entry.searchParams.get("page");
if (/^[1-9]\d*$/.test(page ?? "")) {
  const hash = new URLSearchParams(destination.hash.slice(1));
  hash.set("page", page);
  destination.hash = hash.toString();
}

location.replace(destination);
