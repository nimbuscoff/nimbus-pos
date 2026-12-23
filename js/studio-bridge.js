/* ==========================================================================
   SMART POS - STUDIO PREVIEW & LIVE BRIDGE (studio-bridge.js)
   Communicates between POS and POS Studio Customizer via postMessage,
   supports live receipt simulation, and applies deployed theme tokens.
   ========================================================================== */

(function () {
    const DEPLOYED_CONFIG_KEY = "SMART_POS_STUDIO_ACTIVE_CONFIG";

    // 1. Apply Deployed Configuration on Startup
    function applyDeployedConfig() {
        try {
            const raw = localStorage.getItem(DEPLOYED_CONFIG_KEY);
            if (!raw) return;
            const config = JSON.parse(raw);
            applyConfigToDOM(config, false);
        } catch (e) {
            console.warn("[StudioBridge] Failed to apply deployed config:", e);
        }
    }

    // 2. Core function to apply styling & DOM changes
    function applyConfigToDOM(config, isPreview = true) {
        if (!config || typeof config !== "object") return;
        const root = document.documentElement;
        const body = document.body;

        // --- Theme & Colors ---
        if (config.theme_mode) {
            body.classList.remove("theme-light", "theme-dark");
            body.classList.add(`theme-${config.theme_mode}`);
            if (window.store) window.store.theme = config.theme_mode;
        }

        if (config.theme_primary) {
            root.style.setProperty("--primary", config.theme_primary);
            // Auto generate hover and light variants
            root.style.setProperty("--primary-hover", adjustColorBrightness(config.theme_primary, -15));
            root.style.setProperty("--primary-light", adjustColorBrightness(config.theme_primary, 85, 0.15));
        }

        if (config.theme_radius) {
            root.style.setProperty("--radius-md", config.theme_radius);
            root.style.setProperty("--radius-lg", (parseInt(config.theme_radius) + 4) + "px");
            root.style.setProperty("--radius-sm", Math.max(4, parseInt(config.theme_radius) - 4) + "px");
        }

        // --- Shop Information ---
        if (config.shop_name) {
            const navShopName = document.getElementById("nav-shop-name");
            if (navShopName) navShopName.textContent = config.shop_name;
            const receiptShopName = document.getElementById("receipt-shop-name");
            if (receiptShopName) receiptShopName.textContent = config.shop_name;
            if (window.store && window.store.shopInfo) window.store.shopInfo.name = config.shop_name;
        }

        if (config.shop_branch) {
            const receiptBranch = document.getElementById("receipt-shop-branch");
            if (receiptBranch) receiptBranch.textContent = config.shop_branch;
            if (window.store && window.store.shopInfo) window.store.shopInfo.branch = config.shop_branch;
        }

        if (config.shop_phone) {
            const receiptPhone = document.getElementById("receipt-shop-phone");
            if (receiptPhone) receiptPhone.textContent = "โทร: " + config.shop_phone;
            if (window.store && window.store.shopInfo) window.store.shopInfo.phone = config.shop_phone;
        }

        if (config.shop_tax_id) {
            const receiptTax = document.getElementById("receipt-tax-id");
            if (receiptTax) receiptTax.textContent = "Tax ID: " + config.shop_tax_id;
            if (window.store && window.store.shopInfo) window.store.shopInfo.taxId = config.shop_tax_id;
        }

        // --- Receipt Settings ---
        if (config.receipt_footer_msg) {
            const receiptFooter = document.getElementById("receipt-footer-text");
            if (receiptFooter) receiptFooter.textContent = config.receipt_footer_msg;
            if (window.store && window.store.shopInfo) window.store.shopInfo.receiptFooter = config.receipt_footer_msg;
        }

        if (config.receipt_paper_width) {
            const receiptPaper = document.querySelector(".receipt-paper, #receipt-modal-paper");
            if (receiptPaper) {
                receiptPaper.classList.remove("paper-58mm", "paper-80mm");
                receiptPaper.classList.add(`paper-${config.receipt_paper_width}`);
            }
            if (window.store && window.store.shopInfo) window.store.shopInfo.paperWidth = config.receipt_paper_width;
        }

        // --- PromptPay ---
        if (config.promptpay_id) {
            if (window.store && window.store.shopInfo) {
                window.store.shopInfo.promptPay = config.promptpay_id;
            }
        }
        if (config.promptpay_name) {
            if (window.store && window.store.shopInfo) {
                window.store.shopInfo.promptPayName = config.promptpay_name;
            }
        }

        // --- Tax & Service Charge ---
        if (config.vat_rate !== undefined) {
            const vatLabel = document.getElementById("vat-rate-label");
            if (vatLabel) vatLabel.textContent = `${config.vat_rate}%`;
            if (window.store && window.store.shopInfo) {
                window.store.shopInfo.vatRate = Number(config.vat_rate);
            }
        }
        if (config.vat_enabled !== undefined) {
            const vatToggle = document.getElementById("vat-toggle");
            if (vatToggle) vatToggle.checked = Boolean(config.vat_enabled);
            if (window.store && window.store.shopInfo) {
                window.store.shopInfo.vatEnabled = Boolean(config.vat_enabled);
            }
        }

        // If in preview mode, re-render store-dependent views if available
        if (isPreview && window.store) {
            try {
                if (window.renderCart) window.renderCart();
            } catch (e) {}
        }
    }

    // 3. Render Sample Receipt in Modal for Live Receipt Preview
    function renderLiveSampleReceipt(config) {
        const modal = document.getElementById("modal-receipt");
        const slip = document.getElementById("printable-receipt-slip");
        if (!modal || !slip) return;

        const shopName = config.shop_name || (window.store ? window.store.shopInfo.name : "Smart POS");
        const branch = config.shop_branch || (window.store ? window.store.shopInfo.branch : "");
        const phone = config.shop_phone || (window.store ? window.store.shopInfo.phone : "");
        const taxId = config.shop_tax_id || (window.store ? window.store.shopInfo.taxId : "");
        const footer = config.receipt_footer_msg || (window.store ? window.store.shopInfo.receiptFooter : "ขอบคุณที่มาอุดหนุน โอกาสหน้าเชิญใหม่นะคะ ✨");
        const width = config.receipt_paper_width || "80mm";
        const showQr = config.receipt_show_qr !== false;
        const showTax = config.receipt_show_tax !== false;
        const vatRate = config.vat_rate !== undefined ? config.vat_rate : 7;

        slip.className = `thermal-receipt paper-${width}`;
        slip.innerHTML = `
            <div class="receipt-header" style="text-align: center; margin-bottom: 12px;">
                <h2 style="font-size: 1.15rem; font-weight: 700; margin: 0; color: #0f172a;">${escapeHtml(shopName)}</h2>
                ${branch ? `<div style="font-size: 0.82rem; color: #475569; margin-top: 2px;">${escapeHtml(branch)}</div>` : ""}
                ${phone ? `<div style="font-size: 0.8rem; color: #475569;">โทร: ${escapeHtml(phone)}</div>` : ""}
                ${taxId ? `<div style="font-size: 0.78rem; color: #64748b;">Tax ID: ${escapeHtml(taxId)}</div>` : ""}
                <div style="font-size: 0.75rem; color: #94a3b8; margin-top: 4px;">ตัวอย่างใบเสร็จรับเงิน (Live Preview)</div>
                <div style="border-bottom: 1px dashed #cbd5e1; margin: 8px 0;"></div>
            </div>
            <table style="width: 100%; font-size: 0.85rem; border-collapse: collapse; margin-bottom: 10px; color: #1e293b;">
                <tr>
                    <td style="text-align: left; padding: 2px 0;">1x เอสเพรสโซ่ร้อน (Hot Espresso)</td>
                    <td style="text-align: right; font-weight: 600;">55.00</td>
                </tr>
                <tr>
                    <td style="text-align: left; padding: 2px 0;">1x มัทฉะลาเต้ (Matcha Latte)</td>
                    <td style="text-align: right; font-weight: 600;">85.00</td>
                </tr>
            </table>
            <div style="border-top: 1px dashed #cbd5e1; padding-top: 6px; font-size: 0.85rem; color: #1e293b;">
                <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
                    <span>ราคารวม (Subtotal)</span>
                    <span>140.00 ฿</span>
                </div>
                ${showTax ? `
                <div style="display: flex; justify-content: space-between; font-size: 0.78rem; color: #64748b; margin-bottom: 3px;">
                    <span>ภาษีมูลค่าเพิ่ม VAT (${vatRate}%)</span>
                    <span>9.16 ฿</span>
                </div>` : ""}
                <div style="display: flex; justify-content: space-between; font-size: 1.05rem; font-weight: 700; border-top: 1px solid #334155; padding-top: 6px; margin-top: 4px; color: var(--primary);">
                    <span>ยอดสุทธิ (Total)</span>
                    <span>140.00 ฿</span>
                </div>
            </div>
            <div style="text-align: center; margin-top: 15px;">
                ${showQr ? `
                <div style="display: inline-block; padding: 6px 10px; background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 6px;">
                    <div style="font-size: 0.72rem; font-weight: 600; color: #475569; margin-bottom: 3px;">พร้อมเพย์ PromptPay</div>
                    <div style="width: 80px; height: 80px; background: #f8fafc; display: flex; align-items: center; justify-content: center; font-size: 0.68rem; color: #64748b; margin: 0 auto; border: 1px dashed #cbd5e1; border-radius: 4px;">
                        [ QR SCAN ]
                    </div>
                    <div style="font-size: 0.72rem; font-weight: 600; color: #334155; margin-top: 3px;">${escapeHtml(config.promptpay_id || "081-234-5678")}</div>
                </div>` : ""}
                <div style="font-size: 0.82rem; color: #475569; margin-top: 6px; line-height: 1.4;">
                    ${escapeHtml(footer)}
                </div>
            </div>
        `;

        modal.classList.remove("hidden");
    }

    function closeReceiptModal() {
        const modal = document.getElementById("modal-receipt");
        if (modal) modal.classList.add("hidden");
    }

    function escapeHtml(text) {
        if (!text) return "";
        return String(text)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
    }

    // Helper: Adjust color brightness for tints/shades
    function adjustColorBrightness(hex, percent, alpha = null) {
        let num = parseInt(hex.replace("#", ""), 16);
        if (isNaN(num)) return hex;
        let r = (num >> 16) + Math.round(255 * (percent / 100));
        let g = ((num >> 8) & 0x00FF) + Math.round(255 * (percent / 100));
        let b = (num & 0x0000FF) + Math.round(255 * (percent / 100));
        r = Math.min(255, Math.max(0, r));
        g = Math.min(255, Math.max(0, g));
        b = Math.min(255, Math.max(0, b));
        if (alpha !== null) {
            return `rgba(${r}, ${g}, ${b}, ${alpha})`;
        }
        return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
    }

    // 4. Listen to postMessage from Studio Customizer
    window.addEventListener("message", function (event) {
        const data = event.data;
        if (!data || typeof data !== "object") return;

        switch (data.type) {
            case "POS_STUDIO_PING":
                if (event.source) {
                    event.source.postMessage({
                        type: "POS_STUDIO_PONG",
                        status: "ready",
                        currentStoreInfo: window.store ? window.store.shopInfo : null
                    }, "*");
                }
                break;

            case "POS_STUDIO_PREVIEW_UPDATE":
                applyConfigToDOM(data.config, true);
                if (data.showReceipt) {
                    renderLiveSampleReceipt(data.config);
                }
                break;

            case "POS_STUDIO_DEPLOY":
                applyConfigToDOM(data.config, false);
                if (window.store) {
                    if (window.store.shopInfo) {
                        window.store.shopInfo.name = data.config.shop_name;
                        window.store.shopInfo.branch = data.config.shop_branch;
                        window.store.shopInfo.phone = data.config.shop_phone;
                        window.store.shopInfo.taxId = data.config.shop_tax_id;
                        window.store.shopInfo.promptPay = data.config.promptpay_id;
                        window.store.shopInfo.promptPayName = data.config.promptpay_name;
                        window.store.shopInfo.receiptFooter = data.config.receipt_footer_msg;
                        window.store.shopInfo.paperWidth = data.config.receipt_paper_width;
                        window.store.shopInfo.vatEnabled = Boolean(data.config.vat_enabled);
                        window.store.shopInfo.vatRate = Number(data.config.vat_rate);
                        window.store.shopInfo.primaryColor = data.config.theme_primary;
                    }
                    if (data.config.theme_mode) {
                        window.store.theme = data.config.theme_mode;
                    }
                    window.store.save();
                }
                break;

            case "POS_STUDIO_VIEWPORT":
                if (data.viewport === "receipt") {
                    renderLiveSampleReceipt(data.config);
                } else {
                    closeReceiptModal();
                }
                break;

            case "POS_STUDIO_NAVIGATE":
                if (data.viewId) {
                    if (window.switchView) {
                        window.switchView(data.viewId);
                    } else {
                        const targetBtn = document.querySelector(`.nav-target-btn[data-target="${data.viewId}"]`);
                        if (targetBtn) targetBtn.click();
                    }
                }
                break;
        }
    });

    // Run on startup
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", applyDeployedConfig);
    } else {
        applyDeployedConfig();
    }

    // Expose bridge helper to global scope
    window.POSStudioBridge = {
        applyConfigToDOM: applyConfigToDOM,
        applyDeployedConfig: applyDeployedConfig,
        renderLiveSampleReceipt: renderLiveSampleReceipt
    };
})();
