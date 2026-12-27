// popup.js

const DEFAULT_SETTINGS = { 
    theme: 'carbon', 
    textColor: 'default', 
    linkColor: 'default',
    imgDim: 15, 
    warmth: 0, 
    fontBoost: false, 
    autoSkipNativeDark: true,
    darkPdf: true
};

let currentSettings = { ...DEFAULT_SETTINGS };

// 1. Send Message to content.js (Top-Level Frame Only)
function sendMessageToActiveTab(message, callback) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (!tabs || !tabs[0] || tabs[0].id === undefined) {
            if (callback) callback(null);
            return;
        }
        chrome.tabs.sendMessage(tabs[0].id, message, { frameId: 0 }, (response) => {
            if (chrome.runtime.lastError) {
                if (callback) callback(null);
                return;
            }
            if (callback) callback(response);
        });
    });
}

// 2. Unlock Premium Node UI & Restore Purple {NODE} Header (No innerHTML)
function unlockNodeUI() {
    const nodePanel = document.getElementById("nodePanel");
    const premiumFeatures = document.getElementById("premiumFeatures");
    const appTitle = document.getElementById("appTitle");

    if (nodePanel) nodePanel.classList.add("hidden");
    if (premiumFeatures) premiumFeatures.classList.add("unlocked");
    if (appTitle) {
        appTitle.textContent = "Sovereign Dark ";
        const badge = document.createElement("span");
        badge.style.color = "#c58af9";
        badge.textContent = "{NODE}";
        appTitle.appendChild(badge);
    }
}

// 3. Initialize All Popup Controls & Sync Live With content.js
document.addEventListener("DOMContentLoaded", () => {
    
    const disableBtn = document.getElementById("toggleBtn");
    const statusBadge = document.getElementById("statusBadge");
    const getInvoiceBtn = document.getElementById("getInvoiceBtn");
    const imgDim = document.getElementById("imgDim");
    const imgDimVal = document.getElementById("imgDimVal");
    const autoSkipNativeDark = document.getElementById("autoSkipNativeDark");
    const zapperBtn = document.getElementById("zapperBtn");
    const resetZapsBtn = document.getElementById("resetZapsBtn");
    const themeSwatches = document.querySelectorAll("#themeGrid .theme-swatch");
    const textSwatches = document.querySelectorAll("#textGrid .text-swatch");
    const linkSwatches = document.querySelectorAll("#linkGrid .link-swatch");
    const warmth = document.getElementById("warmth");
    const warmthVal = document.getElementById("warmthVal");
    const fontBoost = document.getElementById("fontBoost");
    const darkPdf = document.getElementById("darkPdf");
    const exportRulesBtn = document.getElementById("exportRulesBtn");
    const importRulesBtn = document.getElementById("importRulesBtn");
    const importRulesInput = document.getElementById("importRulesInput");
    const backupStatus = document.getElementById("backupStatus");

    // Check License State on Load & Listen for Live Popout Unlock
    chrome.storage.local.get(['sovereign_license', 'sovereign_node_license', 'isNodeUnlocked'], (result) => {
        if (result.sovereign_license || result.sovereign_node_license || result.isNodeUnlocked) {
            unlockNodeUI();
        }
    });

    chrome.storage.onChanged.addListener((changes, area) => {
        if (
            area === 'local' &&
            (changes.sovereign_license?.newValue ||
             changes.sovereign_node_license?.newValue ||
             changes.isNodeUnlocked?.newValue)
        ) {
            unlockNodeUI();
        }
    });

    // Launch Expanded Upgrade Popout Window
    if (getInvoiceBtn) {
        getInvoiceBtn.addEventListener("click", () => {
            chrome.windows.create({
                url: chrome.runtime.getURL("upgrade.html"),
                type: "popup",
                width: 860,
                height: 615
            });
            window.close();
        });
    }

    // Sync Popup Sliders, Checkboxes, and Swatches with Settings Object
    function applySettingsToUI(settings) {
        currentSettings = { ...DEFAULT_SETTINGS, ...settings };
        
        if (imgDim && imgDimVal) {
            imgDim.value = currentSettings.imgDim;
            imgDimVal.textContent = `${currentSettings.imgDim}%`;
        }
        if (autoSkipNativeDark) {
            autoSkipNativeDark.checked = !!currentSettings.autoSkipNativeDark;
        }
        if (warmth && warmthVal) {
            warmth.value = currentSettings.warmth;
            warmthVal.textContent = `${currentSettings.warmth}%`;
        }
        if (fontBoost) {
            fontBoost.checked = !!currentSettings.fontBoost;
        }
        if (darkPdf) {
            darkPdf.checked = currentSettings.darkPdf !== false;
        }
        if (themeSwatches.length > 0) {
            themeSwatches.forEach(s => {
                s.classList.toggle("active", s.dataset.theme === currentSettings.theme);
            });
        }
        if (textSwatches.length > 0) {
            textSwatches.forEach(s => {
                s.classList.toggle("active", s.dataset.color === currentSettings.textColor);
            });
        }
        if (linkSwatches.length > 0) {
            const activeLink = currentSettings.linkColor || 'default';
            linkSwatches.forEach(s => {
                s.classList.toggle("active", s.dataset.link === activeLink);
            });
        }
    }

    // Sync Toggle Button & Status Badge with Active Tab State
    function updateStatusUI(enabled, nativeDark) {
        if (!disableBtn || !statusBadge) return;

        if (nativeDark && currentSettings.autoSkipNativeDark) {
            statusBadge.textContent = "NATIVE DARK";
            statusBadge.style.color = "#8ab4f8";
            disableBtn.textContent = "Skipped (Native Dark)";
            disableBtn.classList.add("off");
            return;
        }

        if (enabled) {
            statusBadge.textContent = "ACTIVE";
            statusBadge.style.color = "#8ab4f8";
            disableBtn.textContent = "Disable on this site";
            disableBtn.classList.remove("off");
        } else {
            statusBadge.textContent = "OFF";
            statusBadge.style.color = "#9aa0a6";
            disableBtn.textContent = "Enable on this site";
            disableBtn.classList.add("off");
        }
    }

    // Save Settings & Push Live Update to content.js Immediately
    function pushSettingsUpdate(partialSettings) {
        currentSettings = { ...currentSettings, ...partialSettings };
        chrome.storage.local.set({ ldmSettings: currentSettings }, () => {
            sendMessageToActiveTab({ 
                action: 'updateSettings', 
                settings: currentSettings 
            }, (res) => {
                if (res && res.enabled !== undefined) {
                    updateStatusUI(res.enabled, res.nativeDark);
                } else {
                    sendMessageToActiveTab({ action: 'getStatus' }, (statusRes) => {
                        if (statusRes) updateStatusUI(statusRes.enabled, statusRes.nativeDark);
                    });
                }
            });
        });
    }

    // Load Stored Settings & Query Active Tab Status on Popup Open
    chrome.storage.local.get(['ldmSettings'], (res) => {
        if (res && res.ldmSettings) {
            applySettingsToUI(res.ldmSettings);
        } else {
            applySettingsToUI(DEFAULT_SETTINGS);
        }

        sendMessageToActiveTab({ action: 'getStatus' }, (statusRes) => {
            if (statusRes) {
                if (statusRes.settings) applySettingsToUI(statusRes.settings);
                updateStatusUI(statusRes.enabled, statusRes.nativeDark);
            } else {
                if (statusBadge) {
                    statusBadge.textContent = "INACTIVE";
                    statusBadge.style.color = "#9aa0a6";
                }
            }
        });
    });

    // === 1. DISABLE / ENABLE ON THIS SITE ===
    if (disableBtn) {
        disableBtn.addEventListener("click", () => {
            sendMessageToActiveTab({ action: 'toggleSite' }, (res) => {
                if (res) {
                    updateStatusUI(res.enabled, res.nativeDark);
                }
            });
        });
    }

    // === 2. IMAGE DIMMING SLIDER ===
    if (imgDim && imgDimVal) {
        imgDim.addEventListener("input", () => {
            const val = parseInt(imgDim.value, 10);
            imgDimVal.textContent = `${val}%`;
            pushSettingsUpdate({ imgDim: val });
        });
    }

    // === 3. SKIP NATIVE DARK SITES CHECKBOX ===
    if (autoSkipNativeDark) {
        autoSkipNativeDark.addEventListener("change", () => {
            pushSettingsUpdate({ autoSkipNativeDark: autoSkipNativeDark.checked });
        });
    }

    // === 4. ELEMENT ZAPPER & RESET ===
    if (zapperBtn) {
        zapperBtn.addEventListener("click", () => {
            sendMessageToActiveTab({ action: 'startZapper' }, () => {
                window.close();
            });
        });
    }
    if (resetZapsBtn) {
        resetZapsBtn.addEventListener("click", () => {
            sendMessageToActiveTab({ action: 'resetZaps' });
        });
    }

    // === 5. THEME PALETTE SWATCHES ===
    if (themeSwatches.length > 0) {
        themeSwatches.forEach(swatch => {
            swatch.addEventListener("click", () => {
                themeSwatches.forEach(s => s.classList.remove("active"));
                swatch.classList.add("active");
                pushSettingsUpdate({ theme: swatch.dataset.theme });
            });
        });
    }

    // === 6. TEXT COLOR SWATCHES ===
    if (textSwatches.length > 0) {
        textSwatches.forEach(swatch => {
            swatch.addEventListener("click", () => {
                textSwatches.forEach(s => s.classList.remove("active"));
                swatch.classList.add("active");
                pushSettingsUpdate({ textColor: swatch.dataset.color });
            });
        });
    }

    // === 7. HYPERLINK COLOR SWATCHES ===
    if (linkSwatches.length > 0) {
        linkSwatches.forEach(swatch => {
            swatch.addEventListener("click", () => {
                linkSwatches.forEach(s => s.classList.remove("active"));
                swatch.classList.add("active");
                pushSettingsUpdate({ linkColor: swatch.dataset.link });
            });
        });
    }

    // === 8. WARMTH (BLUE-LIGHT FILTER) SLIDER ===
    if (warmth && warmthVal) {
        warmth.addEventListener("input", () => {
            const val = parseInt(warmth.value, 10);
            warmthVal.textContent = `${val}%`;
            pushSettingsUpdate({ warmth: val });
        });
    }

    // === 9. CRISP FONT ANTI-ALIASING CHECKBOX ===
    if (fontBoost) {
        fontBoost.addEventListener("change", () => {
            pushSettingsUpdate({ fontBoost: fontBoost.checked });
        });
    }

    // === 10. DARKEN PDFs CHECKBOX ===
    if (darkPdf) {
        darkPdf.addEventListener("change", () => {
            pushSettingsUpdate({ darkPdf: darkPdf.checked });
        });
    }

    // === 11. LOCAL JSON EXPORT / IMPORT ===
    const RESERVED_KEYS = new Set([
        "ldmSettings",
        "sovereign_license",
        "sovereign_node_license",
        "isNodeUnlocked",
        "pendingReport"
    ]);

    const VALID_THEMES = new Set(['carbon', 'oled', 'sepia', 'nord', 'gruvbox']);
    const VALID_COLORS = new Set(['default', 'vader', 'matrix', 'purple', 'blue', 'white']);
    const VALID_LINKS = new Set(['default', 'vader', 'matrix', 'blue', 'white', 'theme']);
    const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

    function setBackupStatus(msg, isError = false) {
        if (!backupStatus) return;
        backupStatus.style.display = msg ? "block" : "none";
        backupStatus.textContent = msg;
        backupStatus.style.color = isError ? "#ff6b6b" : "#c58af9";
    }

    if (exportRulesBtn) {
        exportRulesBtn.addEventListener("click", () => {
            chrome.storage.local.get(null, (all) => {
                if (chrome.runtime.lastError || !all) {
                    setBackupStatus("Export failed.", true);
                    return;
                }
                const domains = {};
                const zaps = {};
                for (const [k, v] of Object.entries(all)) {
                    if (RESERVED_KEYS.has(k)) continue;
                    if (k.startsWith("sovereign_zaps_") && Array.isArray(v)) {
                        zaps[k] = v;
                    } else if (typeof v === "boolean") {
                        domains[k] = v;
                    }
                }
                const payload = {
                    app: "Sovereign Dark",
                    schemaVersion: 1,
                    exportedAt: new Date().toISOString(),
                    settings: all.ldmSettings || DEFAULT_SETTINGS,
                    domains,
                    zaps
                };
                const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                const stamp = new Date().toISOString().slice(0, 10);
                a.href = url;
                a.download = `sovereign-dark-backup-${stamp}.json`;
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                setBackupStatus(`Exported ${Object.keys(domains).length} domains, ${Object.keys(zaps).length} zap rules.`);
            });
        });
    }

    if (importRulesBtn && importRulesInput) {
        importRulesBtn.addEventListener("click", () => importRulesInput.click());
        importRulesInput.addEventListener("change", async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            try {
                if (file.size > 512 * 1024) {
                    setBackupStatus("Backup file too large (max 512 KB).", true);
                    return;
                }
                const parsed = JSON.parse(await file.text());
                if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
                    throw new Error("Invalid JSON");
                }

                const toStore = {};
                let domainCount = 0;
                let zapCount = 0;

                if (parsed.settings && typeof parsed.settings === "object" && !Array.isArray(parsed.settings)) {
                    const s = parsed.settings;
                    toStore.ldmSettings = {
                        theme: VALID_THEMES.has(s.theme) ? s.theme : DEFAULT_SETTINGS.theme,
                        textColor: VALID_COLORS.has(s.textColor) ? s.textColor : DEFAULT_SETTINGS.textColor,
                        linkColor: VALID_LINKS.has(s.linkColor) ? s.linkColor : DEFAULT_SETTINGS.linkColor,
                        imgDim: Math.min(50, Math.max(0, Number(s.imgDim) || 0)),
                        warmth: Math.min(100, Math.max(0, Number(s.warmth) || 0)),
                        fontBoost: Boolean(s.fontBoost),
                        autoSkipNativeDark: s.autoSkipNativeDark !== false,
                        darkPdf: s.darkPdf !== false
                    };
                }

                if (parsed.domains && typeof parsed.domains === "object" && !Array.isArray(parsed.domains)) {
                    for (const [host, val] of Object.entries(parsed.domains)) {
                        if (domainCount >= 2000) break;
                        if (
                            !RESERVED_KEYS.has(host) &&
                            !FORBIDDEN_KEYS.has(host) &&
                            !host.startsWith("sovereign_zaps_") &&
                            host.length <= 253 &&
                            typeof val === "boolean"
                        ) {
                            toStore[host] = val;
                            domainCount++;
                        }
                    }
                }

                if (parsed.zaps && typeof parsed.zaps === "object" && !Array.isArray(parsed.zaps)) {
                    for (const [k, val] of Object.entries(parsed.zaps)) {
                        if (zapCount >= 500) break;
                        if (
                            k.startsWith("sovereign_zaps_") &&
                            k.length <= 270 &&
                            !FORBIDDEN_KEYS.has(k) &&
                            Array.isArray(val)
                        ) {
                            const clean = val
                                .filter(s => typeof s === "string" && s.trim().length > 0 && s.length <= 300 && !/[{};@\r\n]|\/\*|\*\/|url\s*\(/i.test(s))
                                .slice(0, 100);
                            if (clean.length > 0) {
                                toStore[k] = clean;
                                zapCount++;
                            }
                        }
                    }
                }

                chrome.storage.local.set(toStore, () => {
                    if (chrome.runtime.lastError) {
                        setBackupStatus("Import failed to save.", true);
                        return;
                    }
                    if (toStore.ldmSettings) {
                        applySettingsToUI(toStore.ldmSettings);
                        sendMessageToActiveTab({ action: "updateSettings", settings: toStore.ldmSettings });
                    }
                    setBackupStatus(`Imported ${domainCount} domains, ${zapCount} zap rules.`);
                });
            } catch (_) {
                setBackupStatus("Invalid backup file.", true);
            } finally {
                importRulesInput.value = "";
            }
        });
    }
});

// Hide PDF darkening UI on Firefox (Bug 1454760 blocks standalone PDF injection)
if (navigator.userAgent.includes('Firefox')) {
  const hideFirefoxPdfUi = () => {
    const darkPdfRow = document.getElementById('darkPdf')?.closest('.checkbox-row');
    if (darkPdfRow) darkPdfRow.style.display = 'none';
    const upgradeSub = document.querySelector('.upgrade-sub');
    if (upgradeSub) {
      upgradeSub.textContent = 'OLED & Custom Colors, Element Zapper & JSON Backup';
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', hideFirefoxPdfUi);
  } else {
    hideFirefoxPdfUi();
  }
}
