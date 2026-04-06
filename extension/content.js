(function () {
  if (location.hostname !== "mail.google.com") {
    return;
  }

  const STORAGE_KEYS = {
    backendUrl: "etracker.backendUrl",
    customer: "etracker.customer",
  };
  const DEFAULT_BACKEND_URL = "http://127.0.0.1:8080";
  const STATUS_POLL_MS = 20000;
  const FORCE_REFRESH_MIN_MS = 5000;
  const RENDER_THROTTLE_MS = 800;
  const sentMessageIds = new Set();
  const state = {
    backendUrl: "",
    senderEmail: "",
    customer: null,
    composeEntries: new Map(),
    prepareInFlight: new Map(),
    recipientDebounceTimers: new Map(),
    statusesByRecipient: new Map(),
    statusesByTime: [],
    fetchInFlight: false,
    lastRefreshAt: 0,
    lastForcedRefreshAt: 0,
    renderScheduled: false,
    lastRenderAt: 0,
  };

  function isLikelySentView() {
    const hash = String(location.hash || "").toLowerCase();
    if (hash.includes("#sent")) {
      return true;
    }

    const url = String(location.href || "").toLowerCase();
    return url.includes(" to:") || url.includes("to%3a");
  }

  function clearAllBadges() {
    document.querySelectorAll(".etracker-status-badge").forEach((node) => node.remove());
  }

  function scheduleBadgeRender() {
    if (state.renderScheduled) {
      return;
    }

    state.renderScheduled = true;
    const now = Date.now();
    const delay = Math.max(0, RENDER_THROTTLE_MS - (now - state.lastRenderAt));

    window.setTimeout(() => {
      state.renderScheduled = false;
      state.lastRenderAt = Date.now();
      renderSentListStatusBadges();
    }, delay);
  }

  function ensureStyles() {
    if (document.getElementById("etracker-status-style")) {
      return;
    }

    const style = document.createElement("style");
    style.id = "etracker-status-style";
    style.textContent = `
      .etracker-status-badge {
        margin-left: 8px;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 12px;
        line-height: 1;
        font-weight: 700;
        user-select: none;
        padding: 2px 6px;
        border-radius: 999px;
        border: 1px solid transparent;
      }

      .etracker-status-badge.sent {
        color: #475569;
        background: #eef2f7;
        border-color: #d5deea;
      }

      .etracker-status-badge.opened-once {
        color: #16a34a;
        background: #e8f8ef;
        border-color: #b8e9c9;
      }

      .etracker-status-badge.opened-many {
        color: #0284c7;
        background: #e6f4ff;
        border-color: #b8e0fb;
        text-shadow: 0 0 8px rgba(2, 132, 199, 0.2);
      }
    `;
    document.head.appendChild(style);
  }

  function extractEmail(raw) {
    if (!raw || typeof raw !== "string") {
      return "";
    }

    const match = raw.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    return match ? match[0].toLowerCase() : "";
  }

  function inferNameFromEmail(email) {
    const local = (email || "").split("@")[0] || "User";
    return local.replace(/[._-]+/g, " ").trim() || "User";
  }

  async function getStorage(keys) {
    return chrome.storage.local.get(keys);
  }

  async function setStorage(values) {
    return chrome.storage.local.set(values);
  }

  function sendMessageToWorker(message) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(message, (response) => {
        const lastError = chrome.runtime.lastError;
        if (lastError) {
          reject(new Error(lastError.message));
          return;
        }

        resolve(response);
      });
    });
  }

  async function callBackend(backendUrl, path, options = {}) {
    const method = options.method || "GET";
    const headers = options.headers || { "Content-Type": "application/json" };

    let response;
    try {
      response = await sendMessageToWorker({
        type: "etracker:apiRequest",
        url: `${backendUrl}${path}`,
        method,
        headers,
        body: options.body,
      });
    } catch (error) {
      console.error("[eTracker][content] worker message failed", {
        method,
        path,
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }

    if (!response) {
      throw new Error("no response from extension service worker");
    }

    if (!response.ok) {
      if (response.error) {
        throw new Error(response.error);
      }

      throw new Error(response.text || `request failed with status ${response.status || "unknown"}`);
    }

    return response.data;
  }

  function extractRecipientFromRow(row) {
    const chip = row.querySelector("span[email], [data-hovercard-id]");
    if (chip) {
      const fromEmailAttr = extractEmail(chip.getAttribute("email") || "");
      if (fromEmailAttr) {
        return fromEmailAttr;
      }

      const fromHover = extractEmail(chip.getAttribute("data-hovercard-id") || "");
      if (fromHover) {
        return fromHover;
      }

      const fromText = extractEmail(chip.textContent || "");
      if (fromText) {
        return fromText;
      }
    }

    const fromRow = extractEmail(row.textContent || "");
    if (fromRow) {
      return fromRow;
    }

    const toTextNode = row.querySelector(".yP, .zF, .yW, span[email]");
    return toTextNode ? extractEmail(toTextNode.textContent || "") : "";
  }

  function getBadgeState(entry) {
    const opens = Number(entry?.total_opens || 0);

    if (opens <= 0) {
      return { className: "sent", text: "✓", title: "Sent" };
    }

    if (opens === 1) {
      return { className: "opened-once", text: "✓✓", title: "Opened once" };
    }

    return {
      className: "opened-many",
      text: "✓✓+",
      title: `Opened ${opens} times`,
    };
  }

  function renderSentListStatusBadges() {
    if (!isLikelySentView()) {
      clearAllBadges();
      return;
    }

    ensureStyles();

    const rows = document.querySelectorAll("tr.zA");
    rows.forEach((row, index) => {
      const recipient = extractRecipientFromRow(row);
      const status = state.statusesByRecipient.get(recipient) || state.statusesByTime[index] || null;

      let badge = row.querySelector(".etracker-status-badge");
      if (!status) {
        if (badge) {
          badge.remove();
        }
        return;
      }

      const target =
        row.querySelector("td.xW .y6") ||
        row.querySelector("td.xW") ||
        row.querySelector(".bog") ||
        row.querySelector(".y6") ||
        row;
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "etracker-status-badge";
        target.appendChild(badge);
      }

      const badgeState = getBadgeState(status);
      badge.className = `etracker-status-badge ${badgeState.className}`;
      badge.textContent = badgeState.text;
      const tooltipRecipient = recipient || status.sent_to || "unknown recipient";
      badge.title = `${badgeState.title} • ${tooltipRecipient}`;
    });
  }

  function upsertLocalStatus(entry) {
    const recipient = extractEmail(entry?.sent_to || "");
    if (!recipient) {
      return;
    }

    const current = state.statusesByRecipient.get(recipient);
    if (!current) {
      state.statusesByRecipient.set(recipient, entry);
      return;
    }

    const currentTime = Date.parse(current.created_at || 0) || 0;
    const nextTime = Date.parse(entry.created_at || 0) || 0;
    if (nextTime >= currentTime) {
      state.statusesByRecipient.set(recipient, entry);
    }
  }

  async function getBackendUrl() {
    const values = await getStorage([STORAGE_KEYS.backendUrl]);
    const backendUrl = (values[STORAGE_KEYS.backendUrl] || DEFAULT_BACKEND_URL).replace(/\/$/, "");

    if (!values[STORAGE_KEYS.backendUrl]) {
      await setStorage({ [STORAGE_KEYS.backendUrl]: backendUrl });
    }

    return backendUrl;
  }

  async function ensureCustomer(backendUrl, senderEmail) {
    const values = await getStorage([STORAGE_KEYS.customer]);
    const storedCustomer = values[STORAGE_KEYS.customer];

    const email = extractEmail(senderEmail || state.senderEmail || storedCustomer?.email || "");
    if (!email) {
      throw new Error("Could not determine sender email from Gmail account context.");
    }

    if (state.customer?.id && extractEmail(state.customer.email || "") === email) {
      return state.customer;
    }

    if (storedCustomer?.id && extractEmail(storedCustomer.email || "") === email) {
      state.customer = storedCustomer;
      return storedCustomer;
    }

    console.log("[eTracker][content] signup request", {
      backendUrl,
      email,
    });

    const payload = await callBackend(backendUrl, "/api/v1/customers/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: {
        name: storedCustomer?.name || inferNameFromEmail(email),
        email,
      },
    });

    if (!payload?.customer?.id) {
      throw new Error("customer signup response missing customer id");
    }

    await setStorage({ [STORAGE_KEYS.customer]: payload.customer });
    state.customer = payload.customer;
    console.log("[eTracker][content] signup resolved", {
      customerId: payload.customer.id,
      created: !!payload.created,
      email: payload.customer.email,
    });
    return payload.customer;
  }

  async function prepareEntryForCompose(message) {
    const composeId = String(message.composeId || "");
    const recipient = extractEmail(message.recipient || "");
    if (!composeId || !recipient) {
      return null;
    }

    const cached = state.composeEntries.get(composeId);
    if (cached?.entry?.id && cached.recipient === recipient) {
      return cached;
    }

    const inFlight = state.prepareInFlight.get(composeId);
    if (inFlight && inFlight.recipient === recipient) {
      return inFlight.promise;
    }

    const preparePromise = (async () => {
      const backendUrl = state.backendUrl || (await getBackendUrl());
      state.backendUrl = backendUrl;
      const customer = await ensureCustomer(backendUrl, message.senderEmail || "");
      const entry = await createEntry(backendUrl, customer.id, recipient);
      const prepared = {
        entry,
        recipient,
        trackingPixelUrl: `${backendUrl}/track/${encodeURIComponent(entry.id || "")}`,
      };
      state.composeEntries.set(composeId, prepared);

      window.postMessage(
        {
          source: "etracker-content",
          type: "ENTRY_READY",
          composeId,
          entryId: entry.id,
          trackingPixelUrl: prepared.trackingPixelUrl,
          recipient,
        },
        "*"
      );

      console.log("[eTracker][content] entry prepared for compose", {
        composeId,
        entryId: entry.id,
        recipient,
      });

      return prepared;
    })();

    state.prepareInFlight.set(composeId, { recipient, promise: preparePromise });

    try {
      return await preparePromise;
    } finally {
      const current = state.prepareInFlight.get(composeId);
      if (current && current.promise === preparePromise) {
        state.prepareInFlight.delete(composeId);
      }
    }
  }

  async function createEntry(backendUrl, customerId, recipient) {
    console.log("[eTracker][content] create entry request", {
      backendUrl,
      customerId,
      recipient,
    });

    const entry = await callBackend(backendUrl, "/api/v1/entries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: {
        customer_id: customerId,
        sent_to: recipient,
      },
    });

    console.log("[eTracker][content] create entry success", {
      entryId: entry?.id || null,
      customerId,
      recipient,
    });
    return entry;
  }

  async function handleEmailSendDetected(message) {
    const emailId = (message.emailId || "").trim();
    if (!emailId) {
      return;
    }

    if (sentMessageIds.has(emailId)) {
      return;
    }
    sentMessageIds.add(emailId);

    try {
      const recipient = extractEmail(message.recipient || "");
      if (!recipient) {
        throw new Error("recipient email is missing from compose context");
      }

      const backendUrl = await getBackendUrl();
      state.backendUrl = backendUrl;
      const prepared = await prepareEntryForCompose({
        composeId: String(message.composeId || ""),
        recipient,
        senderEmail: message.senderEmail || "",
      });
      const entry = prepared?.entry;
      if (!entry?.id) {
        throw new Error("entry was not prepared before send");
      }

      upsertLocalStatus({
        ...entry,
        sent_to: recipient,
        total_opens: 0,
      });
      scheduleBadgeRender();

      window.postMessage(
        {
          source: "etracker-content",
          type: "ENTRY_CREATED",
          emailId,
          entry,
          trackingPixelUrl: prepared.trackingPixelUrl,
          recipient,
          subject: message.subject || "No Subject",
        },
        "*"
      );

      console.log("[eTracker] entry created", {
        entryId: entry.id,
        customerId: entry.customer_id || null,
        recipient,
        composeId: message.composeId || null,
      });
    } catch (error) {
      console.error("[eTracker] failed to process send event", {
        error: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : null,
        composeId: message.composeId || null,
        recipient: message.recipient || null,
      });
      sentMessageIds.delete(emailId);
    }
  }

  async function refreshStatuses(force = false) {
    if (state.fetchInFlight) {
      return;
    }

    const now = Date.now();
    if (!force && now - state.lastRefreshAt < STATUS_POLL_MS) {
      return;
    }
    if (force && now - state.lastForcedRefreshAt < FORCE_REFRESH_MIN_MS) {
      return;
    }

    state.fetchInFlight = true;
    state.lastRefreshAt = now;
    if (force) {
      state.lastForcedRefreshAt = now;
    }

    try {
      const backendUrl = state.backendUrl || (await getBackendUrl());
      state.backendUrl = backendUrl;

      const customer = state.customer || (await ensureCustomer(backendUrl, state.senderEmail));
      console.log("[eTracker][content] refresh statuses request", {
        customerId: customer.id,
        backendUrl,
        force,
      });
      const data = await callBackend(
        backendUrl,
        `/api/v1/customers/${encodeURIComponent(customer.id)}/recent-status?limit=100`,
        { method: "GET" }
      );
      state.statusesByRecipient.clear();
      state.statusesByTime = (data.entries || [])
        .slice()
        .sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0));
      (data.entries || []).forEach((entry) => {
        upsertLocalStatus(entry);
      });

      console.log("[eTracker][content] refresh statuses success", {
        count: (data.entries || []).length,
      });

      scheduleBadgeRender();
    } catch (error) {
      console.error("[eTracker] status refresh failed", error);
    } finally {
      state.fetchInFlight = false;
    }
  }

  function observeMailListChanges() {
    const observer = new MutationObserver(() => {
      scheduleBadgeRender();
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) {
      return;
    }

    const message = event.data;
    if (!message || message.source !== "etracker") {
      return;
    }

    if (message.type === "GMAIL_CONTEXT_READY") {
      state.senderEmail = extractEmail(message.senderEmail || state.senderEmail || "");
      console.log("[eTracker] Gmail context ready", {
        threadId: message.threadId || null,
        senderEmail: state.senderEmail || null,
      });
      void refreshStatuses(true);
      return;
    }

    if (message.type === "COMPOSE_DETECTED") {
      const senderEmail = extractEmail(message.senderEmail || "");
      if (senderEmail) {
        state.senderEmail = senderEmail;
      }
      console.log("[eTracker] compose detected", {
        composeId: message.composeId,
        senderEmail: state.senderEmail || null,
      });
      void refreshStatuses(true);
      return;
    }

    if (message.type === "COMPOSE_RECIPIENT_CHANGED") {
      const composeId = String(message.composeId || "");
      if (!composeId) {
        return;
      }

      const existingTimer = state.recipientDebounceTimers.get(composeId);
      if (existingTimer) {
        clearTimeout(existingTimer);
      }

      const timer = window.setTimeout(() => {
        state.recipientDebounceTimers.delete(composeId);
        void prepareEntryForCompose(message).catch((error) => {
          console.error("[eTracker][content] failed to prepare entry", error);
        });
      }, 450);

      state.recipientDebounceTimers.set(composeId, timer);
      return;
    }

    if (message.type === "EMAIL_SEND_DETECTED") {
      void handleEmailSendDetected(message);
    }
  });

  window.addEventListener("hashchange", () => {
    void refreshStatuses(true);
    scheduleBadgeRender();
  });

  observeMailListChanges();
  window.setInterval(() => {
    if (document.visibilityState === "visible") {
      void refreshStatuses(false);
    }
  }, STATUS_POLL_MS);

  const injectOnce = (src) => {
    const marker = `data-etracker-${src.replace(/[^a-z0-9]/gi, "-")}`;
    if (document.documentElement.hasAttribute(marker)) {
      return;
    }

    document.documentElement.setAttribute(marker, "true");

    const script = document.createElement("script");
    script.src = chrome.runtime.getURL(src);
    script.async = false;
    script.onload = () => script.remove();
    (document.head || document.documentElement).appendChild(script);
  };

  injectOnce("lib/gmail.js");
  injectOnce("inject.js");
  void refreshStatuses(true);
  scheduleBadgeRender();
})();