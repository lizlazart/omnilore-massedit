chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== "DOWNLOAD_SINGLE_IMAGE") return;

  const { url, filename } = msg;
  if (!url || !filename) {
    sendResponse({ ok: false, error: "Missing url or filename" });
    return;
  }

  chrome.downloads.download(
    {
      url,
      filename,
      conflictAction: "uniquify",
      saveAs: false,
    },
    (downloadId) => {
      if (chrome.runtime.lastError || !downloadId) {
        sendResponse({
          ok: false,
          error: chrome.runtime.lastError ? chrome.runtime.lastError.message : "Download failed",
        });
      } else {
        sendResponse({ ok: true, downloadId });
      }
    }
  );

  return true; // Keep message channel open for async sendResponse
});
