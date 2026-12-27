// background.js

function setupContextMenu() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "sovereign-report-issue",
      title: "📸 Report Rendering Issue (Snapshot)",
      contexts: ["action", "page"]
    });
  });
}

chrome.runtime.onInstalled.addListener(setupContextMenu);
chrome.runtime.onStartup.addListener(setupContextMenu);

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== "sovereign-report-issue") return;

  const pageUrl = (tab && tab.url) ? tab.url : (info.pageUrl || "Unknown URL");
  const windowId = tab ? tab.windowId : chrome.windows.WINDOW_ID_CURRENT;

  // Capture a visual snapshot of the currently visible tab (RAM-only via session storage)
  chrome.tabs.captureVisibleTab(windowId, { format: "jpeg", quality: 75 }, (dataUrl) => {
    const screenshot = chrome.runtime.lastError ? null : dataUrl;

    chrome.storage.session.set({
      pendingReport: {
        url: pageUrl,
        screenshot: screenshot,
        timestamp: new Date().toISOString()
      }
    }, () => {
      chrome.windows.create({
        url: chrome.runtime.getURL("report.html"),
        type: "popup",
        width: 480,
        height: 620
      });
    });
  });
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== "toggle-domain") return;

  const activeTab = tab || (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (!activeTab?.id || !activeTab.url || !/^(https?|file):\/\//i.test(activeTab.url)) return;

  chrome.tabs.sendMessage(activeTab.id, { action: "toggleSite" }, { frameId: 0 }, () => {
    void chrome.runtime.lastError;
  });
});
