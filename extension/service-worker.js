const DEFAULT_BACKEND_URL = "http://127.0.0.1:8080";
const API_TIMEOUT_MS = 15000;

chrome.runtime.onInstalled.addListener(async () => {
  const values = await chrome.storage.local.get(["etracker.backendUrl"]);
  if (!values["etracker.backendUrl"]) {
    await chrome.storage.local.set({
      "etracker.backendUrl": DEFAULT_BACKEND_URL,
    });
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== "object") {
    return false;
  }

  if (message.type === "etracker:ping") {
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === "etracker:apiRequest") {
    const method = String(message.method || "GET").toUpperCase();
    const url = String(message.url || "");
    const headers = message.headers && typeof message.headers === "object" ? message.headers : {};

    if (!url) {
      sendResponse({ ok: false, error: "missing url" });
      return false;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT_MS);

    console.log("[eTracker][sw] api request", { method, url });

    fetch(url, {
      method,
      headers,
      body: method === "GET" || method === "HEAD" ? undefined : message.body ? JSON.stringify(message.body) : undefined,
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        clearTimeout(timeoutId);
        const text = await response.text();
        let data = null;

        try {
          data = text ? JSON.parse(text) : null;
        } catch {
          data = null;
        }

        sendResponse({
          ok: response.ok,
          status: response.status,
          text,
          data,
        });
      })
      .catch((error) => {
        clearTimeout(timeoutId);
        const errMsg = error instanceof Error ? error.message : String(error);
        console.error("[eTracker][sw] api request failed", {
          method,
          url,
          error: errMsg,
        });
        sendResponse({
          ok: false,
          error: errMsg,
        });
      });

    return true;
  }

  return false;
});