// upgrade.js

const TARGET_USD = 8.00;
let pollInterval = null;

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

async function updateRegionalPrice() {
    const priceEl = document.getElementById("regionalPriceDisplay");
    if (!priceEl) return;
    const currency = getRegionalCurrency();
    try {
        const res = await fetch("https://blockchain.info/ticker");
        const rates = await res.json();
        const usdRate = rates?.USD?.last;
        if (!usdRate) throw new Error("Missing USD rate");

        const sats = Math.round((TARGET_USD / usdRate) * 100000000);
        const satsFormatted = sats.toLocaleString();

        if (currency === 'USD' || !rates[currency]) {
            priceEl.textContent = `${satsFormatted} Sats (~$8.00 USD)`;
        } else {
            const fxRatio = rates[currency].last / usdRate;
            const localFiat = TARGET_USD * fxRatio;
            const fiatFormatted = (currency === 'JPY' || currency === 'KRW')
                ? Math.round(localFiat).toLocaleString()
                : localFiat.toFixed(2);
            priceEl.textContent = `${satsFormatted} Sats (~${rates[currency].symbol}${fiatFormatted} ${currency} / $8.00 USD)`;
        }
    } catch (e) {
        priceEl.textContent = `~$8.00 USD in Sats`;
    }
}

async function generateInvoice() {
    const qrBox = document.getElementById("qrcode");
    const statusEl = document.getElementById("paymentStatus");
    const bolt11Input = document.getElementById("bol11Input");
    const refreshBtn = document.getElementById("refreshInvoiceBtn");

    if (refreshBtn) refreshBtn.style.display = "none";
    if (statusEl) {
        statusEl.textContent = "Generating native Satoshi invoice...";
        statusEl.style.color = "#9aa0a6";
    }

    try {
        const response = await fetch("https://sovereigndark.xyz/api/v1/licenses/invoice", {
            method: "POST"
        });
        if (!response.ok) throw new Error(`Status ${response.status}`);
        const data = await response.json();
        if (!data.lightning_request) throw new Error("Missing lightning_request");

        if (qrBox) {
            qrBox.innerHTML = "";
            new QRCode(qrBox, {
                text: data.lightning_request,
                width: 156,
                height: 156,
                colorDark: "#000000",
                colorLight: "#ffffff",
                correctLevel: QRCode.CorrectLevel.M
            });
        }

        if (bolt11Input) bolt11Input.value = data.lightning_request;
        if (statusEl) statusEl.textContent = "Scan with any Lightning Wallet — Awaiting payment...";

        startPolling(data.invoice_id);
    } catch (err) {
        console.error("Invoice generation failed:", err);
        if (statusEl) {
            statusEl.textContent = "Could not reach Sovereign Dark Node.";
            statusEl.style.color = "#ef4444";
        }
        if (refreshBtn) refreshBtn.style.display = "block";
    }
}

function startPolling(invoiceId) {
    if (!invoiceId) return;
    if (pollInterval) clearInterval(pollInterval);

    pollInterval = setInterval(async () => {
        try {
            const res = await fetch(`https://sovereigndark.xyz/api/v1/licenses/check?invoice_id=${invoiceId}`);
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
    // Ensure the popout window frames all content with zero scrollbars
    try {
        window.resizeTo(860, 615);
    } catch (e) {}

    updateRegionalPrice();
    generateInvoice();

    const copyBtn = document.getElementById("copyBtn");
    const bolt11Input = document.getElementById("bol11Input");
    const copyFeedback = document.getElementById("copyFeedback");
    const refreshBtn = document.getElementById("refreshInvoiceBtn");
    const verifyKeyBtn = document.getElementById("verifyKeyBtn");
    const licenseInput = document.getElementById("licenseInput");

    if (copyBtn && bolt11Input) {
        copyBtn.addEventListener("click", async () => {
            if (!bolt11Input.value) return;
            try {
                await navigator.clipboard.writeText(bolt11Input.value);
                if (copyFeedback) copyFeedback.textContent = "BOLT11 Invoice copied to clipboard!";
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