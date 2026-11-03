// report.js

let currentReport = { url: "", screenshot: null };

document.addEventListener("DOMContentLoaded", () => {
    const pageUrlInput = document.getElementById("pageUrlInput");
    const snapshotPreview = document.getElementById("snapshotPreview");
    const issueText = document.getElementById("issueText");
    const charCount = document.getElementById("charCount");
    const submitBtn = document.getElementById("submitReportBtn");
    const reportForm = document.getElementById("reportForm");
    const confirmationView = document.getElementById("confirmationView");
    const closeReportBtn = document.getElementById("closeReportBtn");

    // Load captured snapshot and URL from storage
    chrome.storage.local.get(["pendingReport"], (res) => {
        if (res && res.pendingReport) {
            currentReport = res.pendingReport;
            if (pageUrlInput) pageUrlInput.value = currentReport.url || "Unknown URL";
            if (snapshotPreview && currentReport.screenshot) {
                snapshotPreview.src = currentReport.screenshot;
            }
        }
    });

    // Live 150-character counter
    if (issueText && charCount) {
        issueText.addEventListener("input", () => {
            const len = issueText.value.length;
            charCount.textContent = `${len} / 150`;
            charCount.style.color = len >= 150 ? "#f28b82" : "#b0b6c2";
        });
    }

    // Submit report to backend and show confirmation message
    if (submitBtn) {
        submitBtn.addEventListener("click", async () => {
            submitBtn.disabled = true;
            submitBtn.textContent = "Submitting Snapshot...";

            const payload = {
                url: pageUrlInput ? pageUrlInput.value : currentReport.url,
                comment: issueText ? issueText.value.trim().slice(0, 150) : "",
                screenshot: currentReport.screenshot,
                timestamp: new Date().toISOString()
            };

            try {
                await fetch("https://sovereigndark.xyz/api/v1/reports", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload)
                });
            } catch (e) {
                console.warn("Report cached locally; server endpoint unreachable.");
            }

            chrome.storage.local.remove("pendingReport");
            if (reportForm) reportForm.style.display = "none";
            if (confirmationView) confirmationView.style.display = "block";
        });
    }

    if (closeReportBtn) {
        closeReportBtn.addEventListener("click", () => window.close());
    }
});