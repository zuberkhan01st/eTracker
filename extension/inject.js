(function () {
  if (window.__etrackerInjectLoaded) {
    return;
  }

  window.__etrackerInjectLoaded = true;

  const helpers = window.ETrackerGmail;
  if (!helpers || !helpers.isGmailHost || !helpers.isGmailHost()) {
    return;
  }

  const SOURCE = "etracker";
  const composeById = new Map();

  function postToContent(type, payload = {}) {
    window.postMessage({ source: SOURCE, type, ...payload }, "*");
  }

  function generateUUID() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }

    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function extractEmail(raw) {
    if (!raw || typeof raw !== "string") {
      return "";
    }

    const match = raw.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    return match ? match[0].toLowerCase() : "";
  }

  function getSenderEmail() {
    const accountNode =
      document.querySelector("a[aria-label*='Google Account']") ||
      document.querySelector("a[href*='SignOutOptions']") ||
      document.querySelector("div[aria-label*='Google Account']");

    if (!accountNode) {
      return "";
    }

    return (
      extractEmail(accountNode.getAttribute("aria-label") || "") ||
      extractEmail(accountNode.textContent || "")
    );
  }

  function isComposeRoot(node) {
    if (!(node instanceof Element)) {
      return false;
    }

    return !!(
      node.querySelector("input[name='subjectbox']") ||
      node.querySelector("textarea[name='to']") ||
      node.querySelector("div[aria-label='Message Body']")
    );
  }

  function findSendButton(composeRoot) {
    return (
      composeRoot.querySelector("div[role='button'][data-tooltip^='Send']") ||
      composeRoot.querySelector("div[role='button'][data-tooltip*='Send']") ||
      composeRoot.querySelector("div[role='button'][aria-label^='Send']") ||
      composeRoot.querySelector("[command='Send']")
    );
  }

  function extractRecipient(composeRoot) {
    const chips = composeRoot.querySelectorAll("[email]");
    for (const chip of chips) {
      const email = (chip.getAttribute("email") || "").trim().toLowerCase();
      if (email) {
        return email;
      }
    }

    const toInput =
      composeRoot.querySelector("textarea[name='to']") ||
      composeRoot.querySelector("input[aria-label*='To recipients']");
    if (toInput && typeof toInput.value === "string") {
      return extractEmail(toInput.value);
    }

    return "";
  }

  function extractSubject(composeRoot) {
    const subjectInput = composeRoot.querySelector("input[name='subjectbox']");
    return subjectInput && typeof subjectInput.value === "string"
      ? subjectInput.value.trim()
      : "No Subject";
  }

  function getComposeBody(composeRoot) {
    return (
      composeRoot.querySelector("div[aria-label='Message Body']") ||
      composeRoot.querySelector("div[contenteditable='true'][role='textbox']")
    );
  }

  function ensureTrackingPixel(composeRoot, pixelUrl) {
    if (!pixelUrl) {
      return;
    }

    const body = getComposeBody(composeRoot);
    if (!body) {
      console.warn("[eTracker][inject] compose body not found for pixel insertion", {
        composeId: composeRoot.dataset.etrackerComposeId,
      });
      return;
    }

    const existing = body.querySelector("img[data-etracker-pixel='true']");
    if (existing) {
      existing.src = pixelUrl;
      return;
    }

    const img = document.createElement("img");
    img.setAttribute("data-etracker-pixel", "true");
    img.src = pixelUrl;
    img.width = 1;
    img.height = 1;
    img.alt = "";
    img.style.cssText = "width:1px;height:1px;opacity:0;display:block;";
    body.appendChild(img);

    console.log("[eTracker][inject] tracking pixel inserted", {
      composeId: composeRoot.dataset.etrackerComposeId,
      pixelUrl,
    });
  }

  function notifyRecipientChange(composeRoot) {
    const recipient = extractRecipient(composeRoot);
    if (!recipient) {
      return;
    }

    postToContent("COMPOSE_RECIPIENT_CHANGED", {
      composeId: composeRoot.dataset.etrackerComposeId,
      senderEmail: getSenderEmail(),
      recipient,
      subject: extractSubject(composeRoot),
    });
  }

  function addTrackingButton(composeRoot, sendButton) {
    if (!sendButton || composeRoot.querySelector(".etracker-tracking-toggle")) {
      return;
    }

    composeRoot.dataset.etrackerTrackingEnabled = composeRoot.dataset.etrackerTrackingEnabled || "true";

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "etracker-tracking-toggle";
    toggle.textContent = "Track";
    toggle.title = "Disable tracking";
    toggle.style.cssText =
      "margin-left:8px;padding:3px 10px;border-radius:999px;border:1px solid #92b1d2;background:#eaf3ff;color:#0d4f91;font-size:12px;cursor:pointer;line-height:18px;";

    toggle.addEventListener("click", () => {
      const enabled = composeRoot.dataset.etrackerTrackingEnabled !== "false";
      composeRoot.dataset.etrackerTrackingEnabled = enabled ? "false" : "true";
      toggle.style.opacity = enabled ? "0.55" : "1";
      toggle.title = enabled ? "Enable tracking" : "Disable tracking";
      console.log("[eTracker][inject] tracking toggled", {
        composeId: composeRoot.dataset.etrackerComposeId,
        enabled: !enabled,
      });
    });

    const host = sendButton.parentElement || sendButton;
    host.appendChild(toggle);
  }

  function bindSend(composeRoot) {
    const sendButton = findSendButton(composeRoot);
    if (!sendButton || sendButton.dataset.etrackerSendBound === "true") {
      return;
    }

    sendButton.dataset.etrackerSendBound = "true";
    addTrackingButton(composeRoot, sendButton);

    sendButton.addEventListener(
      "click",
      () => {
        if (composeRoot.dataset.etrackerTrackingEnabled === "false") {
          console.log("[eTracker][inject] send ignored (tracking disabled)", {
            composeId: composeRoot.dataset.etrackerComposeId,
          });
          return;
        }

        const recipient = extractRecipient(composeRoot);
        if (!recipient) {
          console.warn("[eTracker][inject] recipient missing at send click", {
            composeId: composeRoot.dataset.etrackerComposeId,
          });
          return;
        }

        if (composeRoot.dataset.etrackerTrackingPixelUrl) {
          ensureTrackingPixel(composeRoot, composeRoot.dataset.etrackerTrackingPixelUrl);
        } else {
          console.warn("[eTracker][inject] send without prepared pixel url", {
            composeId: composeRoot.dataset.etrackerComposeId,
            recipient,
          });
        }

        console.log("[eTracker][inject] send detected", {
          composeId: composeRoot.dataset.etrackerComposeId,
          recipient,
          subject: extractSubject(composeRoot),
        });

        postToContent("EMAIL_SEND_DETECTED", {
          composeId: composeRoot.dataset.etrackerComposeId,
          emailId: generateUUID(),
          senderEmail: getSenderEmail(),
          recipient,
          subject: extractSubject(composeRoot),
          sentAt: new Date().toISOString(),
        });
      },
      true
    );
  }

  function bindCompose(composeRoot) {
    if (!(composeRoot instanceof Element) || composeRoot.dataset.etrackerComposeBound === "true") {
      return;
    }

    composeRoot.dataset.etrackerComposeBound = "true";
    composeRoot.dataset.etrackerComposeId = composeRoot.dataset.etrackerComposeId || generateUUID();
    composeRoot.dataset.etrackerTrackingEnabled = "true";
    composeById.set(composeRoot.dataset.etrackerComposeId, composeRoot);

    bindSend(composeRoot);
    postToContent("COMPOSE_DETECTED", {
      composeId: composeRoot.dataset.etrackerComposeId,
      senderEmail: getSenderEmail(),
      threadId: helpers.getCurrentThreadId ? helpers.getCurrentThreadId() : null,
    });
    console.log("[eTracker][inject] compose bound", {
      composeId: composeRoot.dataset.etrackerComposeId,
      senderEmail: getSenderEmail() || null,
    });

    const observer = new MutationObserver(() => {
      bindSend(composeRoot);
      notifyRecipientChange(composeRoot);
    });

    observer.observe(composeRoot, { childList: true, subtree: true });

    composeRoot.addEventListener("input", () => {
      notifyRecipientChange(composeRoot);
    });

    composeRoot.addEventListener("keyup", () => {
      notifyRecipientChange(composeRoot);
    });

    notifyRecipientChange(composeRoot);
  }

  function scanForComposeRoots(root = document) {
    const candidates = root.querySelectorAll("div[role='dialog'], div.M9");
    candidates.forEach((node) => {
      if (isComposeRoot(node)) {
        bindCompose(node);
      }
    });
  }

  function initComposeTracking() {
    scanForComposeRoots(document);

    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach((node) => {
          if (!(node instanceof Element)) {
            return;
          }

          if (node.matches("div[role='dialog'], div.M9") && isComposeRoot(node)) {
            bindCompose(node);
          }

          scanForComposeRoots(node);
        });
      });
    });

    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  postToContent("GMAIL_CONTEXT_READY", {
    threadId: helpers.getCurrentThreadId ? helpers.getCurrentThreadId() : null,
    senderEmail: getSenderEmail(),
  });
  console.log("[eTracker][inject] gmail context ready", {
    threadId: helpers.getCurrentThreadId ? helpers.getCurrentThreadId() : null,
    senderEmail: getSenderEmail() || null,
  });

  window.addEventListener("message", (event) => {
    if (event.source !== window) {
      return;
    }

    const message = event.data;
    if (!message || message.source !== "etracker-content") {
      return;
    }

    if (message.type === "ENTRY_READY") {
      const composeId = message.composeId || "";
      const composeRoot = composeById.get(composeId);
      if (!composeRoot) {
        return;
      }

      composeRoot.dataset.etrackerEntryId = message.entryId || "";
      composeRoot.dataset.etrackerTrackingPixelUrl = message.trackingPixelUrl || "";
      ensureTrackingPixel(composeRoot, message.trackingPixelUrl || "");
      console.log("[eTracker][inject] entry ready", {
        composeId,
        entryId: message.entryId || null,
      });
    }
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initComposeTracking, { once: true });
  } else {
    initComposeTracking();
  }
})();