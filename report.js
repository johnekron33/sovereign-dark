// report.js

let currentReport = { url: "", screenshot: null };

function sanitizeReportUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return "Unknown URL";
    try {
        const u = new URL(rawUrl);
        if (u.protocol === "http:" || u.protocol === "https:") {
            return `${u.origin}${u.pathname}`;
        }
        return rawUrl.split(/[?#]/)[0];
    } catch (_) {
        return rawUrl.split(/[?#]/)[0];
    }
}

document.addEventListener("DOMContentLoaded", () => {
    const pageUrlInput = document.getElementById("pageUrlInput");
    const snapshotPreview = document.getElementById("snapshotPreview");
    const issueText = document.getElementById("issueText");
    const charCount = document.getElementById("charCount");
    const submitBtn = document.getElementById("submitReportBtn");
    const reportForm = document.getElementById("reportForm");
    const confirmationView = document.getElementById("confirmationView");
    const closeReportBtn = document.getElementById("closeReportBtn");

    // Load captured snapshot and sanitized URL from RAM-only session storage
    chrome.storage.session.get(["pendingReport"], (res) => {
        if (res && res.pendingReport) {
            currentReport = res.pendingReport;
            if (pageUrlInput) pageUrlInput.value = sanitizeReportUrl(currentReport.url);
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

    // Submit report to backend and verify HTTP 2xx before confirming
    if (submitBtn) {
        submitBtn.addEventListener("click", async () => {
            submitBtn.disabled = true;
            submitBtn.textContent = "Submitting Snapshot...";

            const payload = {
                url: pageUrlInput ? pageUrlInput.value.trim() : sanitizeReportUrl(currentReport.url),
                comment: issueText ? issueText.value.trim().slice(0, 150) : "",
                screenshot: currentReport.screenshot,
                timestamp: new Date().toISOString()
            };

            try {
                const res = await fetch("https://sovereigndark.xyz/api/v1/reports", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload)
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);

                chrome.storage.session.remove("pendingReport");
                if (reportForm) reportForm.style.display = "none";
                if (confirmationView) confirmationView.style.display = "block";
            } catch (e) {
                submitBtn.disabled = false;
                submitBtn.textContent = "Submission Failed — Retry";
            }
        });
    }

    if (closeReportBtn) {
        closeReportBtn.addEventListener("click", () => window.close());
    }
});
