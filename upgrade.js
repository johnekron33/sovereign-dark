// upgrade.js

const TARGET_USD = 8.00;
let pollInterval = null;
let currentMode = "lightning"; // "lightning" | "onchain"
let activeInvoiceData = null;

function getRegionalCurrency() {
    const lang = navigator.language || 'en-US';
    if (lang.includes('GB')) return 'GBP';
    if (lang.includes('AU')) return 'AUD';
    if (lang.includes('CA')) return 'CAD';
    if (lang.includes('JP')) return 'JPY';
    if (lang.includes('KR')) return 'KRW';
    if (lang.match(/^(de|fr|es|it|nl|fi|pt)/)) return 'EUR';
    return 'USD';
}

async function updateRegionalPrice(overrideSats = null) {
    const priceEl = document.getElementById("regionalPriceDisplay");
    if (!priceEl) return;
    const currency = getRegionalCurrency();
    try {
        const res = await fetch("https://blockchain.info/ticker");
        const rates = await res.json();
        const usdRate = rates?.USD?.last;
        if (!usdRate) throw new Error("Missing USD rate");

        const sats = overrideSats || Math.round((TARGET_USD / usdRate) * 100000000);
        const satsFormatted = sats.toLocaleString();
        const btcFormatted = (sats / 100000000).toFixed(8);
        const amountLabel = currentMode === "onchain"
            ? `${btcFormatted} BTC (${satsFormatted} Sats)`
            : `${satsFormatted} Sats`;

        if (currency === 'USD' || !rates[currency]) {
            priceEl.textContent = `${amountLabel} (~$8.00 USD)`;
        } else {
            const fxRatio = rates[currency].last / usdRate;
            const localFiat = TARGET_USD * fxRatio;
            const fiatFormatted = (currency === 'JPY' || currency === 'KRW')
                ? Math.round(localFiat).toLocaleString()
                : localFiat.toFixed(2);
            priceEl.textContent = `${amountLabel} (~${rates[currency].symbol}${fiatFormatted} ${currency} / $8.00 USD)`;
        }
    } catch (e) {
        if (overrideSats) {
            const btcFormatted = (overrideSats / 100000000).toFixed(8);
            priceEl.textContent = currentMode === "onchain"
                ? `${btcFormatted} BTC (~$8.00 USD)`
                : `${overrideSats.toLocaleString()} Sats (~$8.00 USD)`;
        } else {
            priceEl.textContent = `~$8.00 USD in BTC`;
        }
    }
}

function renderPaymentMode() {
    const qrBox = document.getElementById("qrcode");
    const statusEl = document.getElementById("paymentStatus");
    const bolt11Input = document.getElementById("bol11Input");
    const titleEl = document.getElementById("checkoutTitle");
    const lnBtn = document.getElementById("modeLightningBtn");
    const ocBtn = document.getElementById("modeOnchainBtn");

    if (lnBtn && ocBtn) {
        if (currentMode === "lightning") {
            lnBtn.style.background = "#2563eb";
            lnBtn.style.borderColor = "#3b82f6";
            lnBtn.style.color = "#ffffff";
            ocBtn.style.background = "#141517";
            ocBtn.style.borderColor = "#3c4043";
            ocBtn.style.color = "#9aa0a6";
        } else {
            ocBtn.style.background = "#f7931a";
            ocBtn.style.borderColor = "#f7931a";
            ocBtn.style.color = "#0d0e11";
            lnBtn.style.background = "#141517";
            lnBtn.style.borderColor = "#3c4043";
            lnBtn.style.color = "#9aa0a6";
        }
    }

    if (titleEl) {
        titleEl.textContent = currentMode === "lightning"
            ? "⚡ Lightning Network Checkout"
            : "₿ On-Chain Bitcoin Checkout";
    }

    if (!activeInvoiceData) {
        updateRegionalPrice();
        return;
    }

    updateRegionalPrice(activeInvoiceData.sats || null);

    const qrText = currentMode === "lightning"
        ? activeInvoiceData.lightning_request
        : (activeInvoiceData.onchain_uri || activeInvoiceData.onchain_address);

    const copyText = currentMode === "lightning"
        ? activeInvoiceData.lightning_request
        : activeInvoiceData.onchain_address;

    if (qrBox && qrText) {
        qrBox.innerHTML = "";
        new QRCode(qrBox, {
            text: qrText,
            width: 156,
            height: 156,
            colorDark: "#000000",
            colorLight: "#ffffff",
            correctLevel: QRCode.CorrectLevel.M
        });
    }

    if (bolt11Input) {
        bolt11Input.placeholder = currentMode === "lightning" ? "lnbc..." : "bc1q...";
        bolt11Input.value = copyText || "";
    }

    if (statusEl) {
        statusEl.style.color = "#9aa0a6";
        statusEl.textContent = currentMode === "lightning"
            ? "Scan with any Lightning Wallet — Awaiting payment..."
            : `Send exact ${activeInvoiceData.btc_amount || ""} BTC — Unlocks on broadcast...`;
    }
}

async function generateInvoice() {
    const statusEl = document.getElementById("paymentStatus");
    const refreshBtn = document.getElementById("refreshInvoiceBtn");

    if (refreshBtn) refreshBtn.style.display = "none";
    if (statusEl) {
        statusEl.textContent = "Generating native Bitcoin & Lightning checkout...";
        statusEl.style.color = "#9aa0a6";
    }

    try {
        const response = await fetch("https://sovereigndark.xyz/api/v1/licenses/invoice", {
            method: "POST"
        });
        if (!response.ok) throw new Error(`Status ${response.status}`);
        const data = await response.json();
        if (!data.lightning_request && !data.onchain_address) {
            throw new Error("Missing payment endpoints");
        }

        activeInvoiceData = data;
        renderPaymentMode();
        startPolling(data.invoice_id, data.receive_request_id);
    } catch (err) {
        console.error("Invoice generation failed:", err);
        if (statusEl) {
            statusEl.textContent = "Could not reach Sovereign Dark Node.";
            statusEl.style.color = "#ef4444";
        }
        if (refreshBtn) refreshBtn.style.display = "block";
    }
}

function startPolling(invoiceId, receiveRequestId) {
    if (!invoiceId && !receiveRequestId) return;
    if (pollInterval) clearInterval(pollInterval);

    pollInterval = setInterval(async () => {
        try {
            const params = new URLSearchParams();
            if (invoiceId) params.set("invoice_id", invoiceId);
            if (receiveRequestId) params.set("receive_request_id", receiveRequestId);

            const res = await fetch(`https://sovereigndark.xyz/api/v1/licenses/check?${params.toString()}`);
            if (!res.ok) return;
            const pollData = await res.json();

            if (pollData.paid || pollData.status === "PAID") {
                clearInterval(pollInterval);
                const keyToSave = pollData.license_key || "NODE_VERIFIED";
                activateLicense(keyToSave);
            }
        } catch (e) {}
    }, 3000);
}

function activateLicense(key) {
    const statusEl = document.getElementById("paymentStatus");
    if (statusEl) {
        statusEl.textContent = "✅ Sovereign Dark {NODE} Activated! Closing window...";
        statusEl.style.color = "#00ff41";
    }
    chrome.storage.local.set({
        sovereign_license: key,
        sovereign_node_license: key,
        isNodeUnlocked: true
    }, () => {
        setTimeout(() => window.close(), 1400);
    });
}

document.addEventListener("DOMContentLoaded", () => {
    try {
        window.resizeTo(860, 635);
    } catch (e) {}

    updateRegionalPrice();
    generateInvoice();

    const modeLightningBtn = document.getElementById("modeLightningBtn");
    const modeOnchainBtn = document.getElementById("modeOnchainBtn");
    const copyBtn = document.getElementById("copyBtn");
    const bolt11Input = document.getElementById("bol11Input");
    const copyFeedback = document.getElementById("copyFeedback");
    const refreshBtn = document.getElementById("refreshInvoiceBtn");
    const verifyKeyBtn = document.getElementById("verifyKeyBtn");
    const licenseInput = document.getElementById("licenseInput");

    if (modeLightningBtn) {
        modeLightningBtn.addEventListener("click", () => {
            currentMode = "lightning";
            renderPaymentMode();
        });
    }

    if (modeOnchainBtn) {
        modeOnchainBtn.addEventListener("click", () => {
            currentMode = "onchain";
            renderPaymentMode();
        });
    }

    if (copyBtn && bolt11Input) {
        copyBtn.addEventListener("click", async () => {
            if (!bolt11Input.value) return;
            const label = currentMode === "lightning"
                ? "BOLT11 Invoice copied to clipboard!"
                : "Bitcoin address copied to clipboard!";
            try {
                await navigator.clipboard.writeText(bolt11Input.value);
                if (copyFeedback) copyFeedback.textContent = label;
                setTimeout(() => { if (copyFeedback) copyFeedback.textContent = ""; }, 2500);
            } catch (e) {
                bolt11Input.select();
                document.execCommand("copy");
            }
        });
    }

    if (refreshBtn) {
        refreshBtn.addEventListener("click", generateInvoice);
    }

    const stripeCheckoutBtn = document.getElementById("stripeCheckoutBtn");
    const statusEl = document.getElementById("paymentStatus");

    if (stripeCheckoutBtn) {
        stripeCheckoutBtn.addEventListener("click", async () => {
            stripeCheckoutBtn.disabled = true;
            const originalText = stripeCheckoutBtn.textContent;
            stripeCheckoutBtn.textContent = "Opening Stripe Checkout...";
            try {
                const res = await fetch("https://sovereigndark.xyz/api/v1/checkout/stripe", {
                    method: "POST"
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data = await res.json();
                if (!data.checkout_url) throw new Error("Missing checkout_url");
                window.open(data.checkout_url, "_blank", "noopener,noreferrer");
            } catch (err) {
                if (statusEl) {
                    statusEl.textContent = "Could not start Stripe checkout.";
                    statusEl.style.color = "#ef4444";
                }
            } finally {
                stripeCheckoutBtn.disabled = false;
                stripeCheckoutBtn.textContent = originalText;
            }
        });
    }

    if (verifyKeyBtn && licenseInput) {
        verifyKeyBtn.addEventListener("click", async () => {
            const key = licenseInput.value.trim().toUpperCase();
            if (!key) return;
            verifyKeyBtn.disabled = true;
            verifyKeyBtn.textContent = "Verifying...";
            try {
                const res = await fetch("https://sovereigndark.xyz/api/v1/license/verify", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ license_key: key })
                });
                const data = await res.json();
                if (res.ok && data.valid) {
                    activateLicense(key);
                } else {
                    if (statusEl) {
                        statusEl.textContent = "Invalid or inactive license key.";
                        statusEl.style.color = "#ef4444";
                    }
                    verifyKeyBtn.disabled = false;
                    verifyKeyBtn.textContent = "Verify Node Access";
                }
            } catch (err) {
                if (statusEl) {
                    statusEl.textContent = "License server unreachable.";
                    statusEl.style.color = "#ef4444";
                }
                verifyKeyBtn.disabled = false;
                verifyKeyBtn.textContent = "Verify Node Access";
            }
        });
    }
});

// Omit standalone PDF darkening copy on Firefox (Bug 1454760)
if (navigator.userAgent.includes('Firefox')) {
  const updateFirefoxUpgradeCopy = () => {
    document.querySelectorAll('.benefit-title').forEach((el) => {
      if (el.textContent.includes('Dark PDFs')) {
        el.textContent = '⚡ Element Zapper & Offline JSON Backup';
      }
    });
    document.querySelectorAll('.benefit-desc').forEach((el) => {
      if (el.textContent.includes('auto-darken PDFs')) {
        el.textContent = 'Permanently zap page elements per site, enable crisp font sharpening, and export/import your rules locally as JSON.';
      }
    });
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', updateFirefoxUpgradeCopy);
  } else {
    updateFirefoxUpgradeCopy();
  }
}
