const STORAGE_KEYS = {
  backendUrl: "etracker.backendUrl",
  customer: "etracker.customer",
};

const backendInput = document.getElementById("backend");
const nameInput = document.getElementById("name");
const emailInput = document.getElementById("email");
const signupButton = document.getElementById("signup");
const refreshButton = document.getElementById("refresh");
const clearButton = document.getElementById("clear");
const statusNode = document.getElementById("status");
const entriesNode = document.getElementById("entries");

async function getStorage(keys) {
  return chrome.storage.local.get(keys);
}

async function setStorage(values) {
  return chrome.storage.local.set(values);
}

async function removeStorage(keys) {
  return chrome.storage.local.remove(keys);
}

function setStatus(text, isError = false) {
  statusNode.textContent = text;
  statusNode.style.color = isError ? "#b91c1c" : "var(--muted)";
}

function renderEntries(entries) {
  if (!entries || entries.length === 0) {
    entriesNode.innerHTML = '<div class="meta">No recent entries yet.</div>';
    return;
  }

  entriesNode.innerHTML = entries
    .map((entry) => {
      const tick = entry.has_open ? '<span class="tick">✓✓</span>' : '<span class="dot">•</span>';
      const opens = Number(entry.total_opens || 0);
      const lastOpen = entry.last_open ? new Date(entry.last_open).toLocaleString() : "Never";

      return `
        <div class="entry">
          <div>${tick} <strong>${entry.sent_to}</strong></div>
          <div class="meta">Opens: ${opens} | Last: ${lastOpen}</div>
          <div class="meta">Entry: ${entry.entry_id}</div>
          <div class="meta">Latest Event: ${entry.latest_event_id || "-"}</div>
        </div>
      `;
    })
    .join("");
}

async function signupCustomer() {
  const backendUrl = backendInput.value.trim().replace(/\/$/, "");
  const name = nameInput.value.trim();
  const email = emailInput.value.trim().toLowerCase();

  if (!backendUrl || !email) {
    setStatus("Backend URL and email are required.", true);
    return;
  }

  signupButton.disabled = true;
  setStatus("Signing up customer...");

  try {
    const response = await fetch(`${backendUrl}/api/v1/customers/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email }),
    });

    if (!response.ok) {
      throw new Error(await response.text());
    }

    const data = await response.json();
    await setStorage({
      [STORAGE_KEYS.backendUrl]: backendUrl,
      [STORAGE_KEYS.customer]: data.customer,
    });

    setStatus(data.created ? "Customer created." : "Customer already exists. Loaded.");
    await refreshStatuses();
  } catch (error) {
    setStatus(`Signup failed: ${String(error)}`, true);
  } finally {
    signupButton.disabled = false;
  }
}

async function refreshStatuses() {
  const values = await getStorage([STORAGE_KEYS.backendUrl, STORAGE_KEYS.customer]);
  const backendUrl = values[STORAGE_KEYS.backendUrl];
  const customer = values[STORAGE_KEYS.customer];

  if (!backendUrl || !customer?.id) {
    setStatus("Signup customer first.", true);
    return;
  }

  refreshButton.disabled = true;
  setStatus("Fetching recent statuses...");

  try {
    const response = await fetch(
      `${backendUrl}/api/v1/customers/${encodeURIComponent(customer.id)}/recent-status?limit=20`
    );

    if (!response.ok) {
      throw new Error(await response.text());
    }

    const data = await response.json();
    renderEntries(data.entries || []);
    setStatus(`Loaded ${data.entries?.length || 0} recent entries for ${customer.email}.`);
  } catch (error) {
    setStatus(`Refresh failed: ${String(error)}`, true);
  } finally {
    refreshButton.disabled = false;
  }
}

async function clearData() {
  await removeStorage([STORAGE_KEYS.backendUrl, STORAGE_KEYS.customer]);
  nameInput.value = "";
  emailInput.value = "";
  entriesNode.innerHTML = "";
  setStatus("Cleared local extension data.");
}

async function bootstrap() {
  const values = await getStorage([STORAGE_KEYS.backendUrl, STORAGE_KEYS.customer]);
  if (values[STORAGE_KEYS.backendUrl]) {
    backendInput.value = values[STORAGE_KEYS.backendUrl];
  }

  if (values[STORAGE_KEYS.customer]) {
    const customer = values[STORAGE_KEYS.customer];
    nameInput.value = customer.name || "";
    emailInput.value = customer.email || "";
    await refreshStatuses();
    return;
  }

  renderEntries([]);
}

signupButton.addEventListener("click", signupCustomer);
refreshButton.addEventListener("click", refreshStatuses);
clearButton.addEventListener("click", clearData);

void bootstrap();