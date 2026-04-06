(function () {
  if (window.ETrackerGmail) {
    return;
  }

  const isGmailHost = () => location.hostname === "mail.google.com";

  const getCurrentThreadId = () => {
    const hash = location.hash || "";
    const match = hash.match(/[?&]th=([^&]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  };

  const waitForElement = (selector, timeoutMs = 5000) => {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(selector);
      if (existing) {
        resolve(existing);
        return;
      }

      const observer = new MutationObserver(() => {
        const element = document.querySelector(selector);
        if (element) {
          observer.disconnect();
          resolve(element);
        }
      });

      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
      });

      window.setTimeout(() => {
        observer.disconnect();
        reject(new Error(`Timed out waiting for ${selector}`));
      }, timeoutMs);
    });
  };

  window.ETrackerGmail = {
    isGmailHost,
    getCurrentThreadId,
    waitForElement,
  };
})();