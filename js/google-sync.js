/**
 * SMART POS - Google Drive & Google Sheets Sync Module
 * Enables real-time & backup syncing to Google Sheets database & Google Drive storage.
 */
class GooglePOSSync {
    constructor() {
        this.storageKeyUrl = "SMART_POS_GOOGLE_SCRIPT_URL";
        this.storageKeyScannerUrl = "pos_custom_cloud_url";
        this.defaultExecUrl = "https://script.google.com/macros/s/AKfycbx-R8wBiA6_GOMLwWy3VGNpRFqY9WnwFfRwsOMUMCwchqfIr7f5W5f-EEIJ0W7ctUs1/exec";
        this.defaultDevScannerUrl = "https://script.google.com/macros/s/AKfycbzgpUESJ1QaGto4MzhPeMSgKLUaZOxlW1zIDdwxVkw/dev";

        let savedDbUrl = (localStorage.getItem(this.storageKeyUrl) || "").trim();
        let savedScannerUrl = (localStorage.getItem(this.storageKeyScannerUrl) || "").trim();

        // Auto-migrate deprecated deployment ID AKfycby0q-... so old cached URLs never persist
        if (savedDbUrl && savedDbUrl.includes("AKfycby0q-")) {
            savedDbUrl = this.defaultExecUrl;
            localStorage.setItem(this.storageKeyUrl, savedDbUrl);
        }
        if (savedScannerUrl && savedScannerUrl.includes("AKfycby0q-")) {
            savedScannerUrl = this.defaultDevScannerUrl;
            localStorage.setItem(this.storageKeyScannerUrl, savedScannerUrl);
        }

        // Smart Guard: If a /dev URL was accidentally placed into the main Database URL field,
        // move it to the Mobile Scanner URL and restore the /exec Database URL so Google Sheets stays connected!
        if (savedDbUrl && savedDbUrl.endsWith("/dev")) {
            if (!savedScannerUrl) {
                savedScannerUrl = savedDbUrl;
                localStorage.setItem(this.storageKeyScannerUrl, savedScannerUrl);
            }
            savedDbUrl = this.defaultExecUrl;
            localStorage.setItem(this.storageKeyUrl, savedDbUrl);
        }

        if (!savedDbUrl) {
            savedDbUrl = this.defaultExecUrl;
            localStorage.setItem(this.storageKeyUrl, savedDbUrl);
        }

        if (!savedScannerUrl || savedScannerUrl.endsWith("/dev")) {
            // Default to Production /exec (never admin-only /dev) so any staff phone can scan QR without Google Login
            const isHostedHttps = typeof window !== "undefined" && window.location && window.location.protocol === "https:" && !["localhost", "127.0.0.1"].includes(window.location.hostname);
            if (isHostedHttps && savedDbUrl) {
                let p = window.location.pathname || "/";
                p = p.substring(0, p.lastIndexOf("/") + 1) + "scanner.html";
                savedScannerUrl = `${window.location.origin}${p}?gas=${encodeURIComponent(savedDbUrl)}`;
            } else {
                savedScannerUrl = savedDbUrl;
            }
            localStorage.setItem(this.storageKeyScannerUrl, savedScannerUrl);
        }

        this.scriptUrl = savedDbUrl;
        this.scannerUrl = savedScannerUrl;
        this.autoSyncSales = localStorage.getItem("SMART_POS_AUTO_SYNC_GOOGLE") === "true";
    }

    getScriptUrl() {
        return this.scriptUrl || this.defaultExecUrl;
    }

    setScriptUrl(url) {
        const clean = (url || "").trim();
        // If user pastes a /dev URL into the Database URL box, save it as the Mobile Scanner URL
        // and keep the /exec Database URL intact so Google Sheets sync doesn't break!
        if (clean.endsWith("/dev")) {
            this.setScannerUrl(clean);
            if (!this.scriptUrl || this.scriptUrl.endsWith("/dev")) {
                this.scriptUrl = this.defaultExecUrl;
            }
            localStorage.setItem(this.storageKeyUrl, this.scriptUrl);
            return;
        }
        this.scriptUrl = clean || this.defaultExecUrl;
        localStorage.setItem(this.storageKeyUrl, this.scriptUrl);
    }

    getScannerUrl() {
        return localStorage.getItem(this.storageKeyScannerUrl) || this.scannerUrl || this.getScriptUrl();
    }

    setScannerUrl(url) {
        this.scannerUrl = (url || "").trim();
        if (this.scannerUrl) {
            localStorage.setItem(this.storageKeyScannerUrl, this.scannerUrl);
        } else {
            localStorage.removeItem(this.storageKeyScannerUrl);
        }
    }

    setAutoSync(enabled) {
        this.autoSyncSales = !!enabled;
        localStorage.setItem("SMART_POS_AUTO_SYNC_GOOGLE", this.autoSyncSales ? "true" : "false");
    }

    validateUrl(url) {
        const cleanUrl = (url || "").trim();
        if (!cleanUrl) {
            return { valid: false, error: "ยังไม่ได้ระบุ Web App URL" };
        }
        if (cleanUrl.includes("docs.google.com/spreadsheets")) {
            return { 
                valid: false, 
                error: "คุณกำลังใส่ลิงก์ไฟล์ Google Sheets โดยตรง! ต้องใช้ลิงก์ 'Web App URL' ที่ได้จากการ Deploy ใน Google Apps Script (ขึ้นต้นด้วย https://script.google.com/macros/s/.../exec)" 
            };
        }
        if (cleanUrl.includes("script.google.com") && cleanUrl.endsWith("/edit")) {
            return { 
                valid: false, 
                error: "คุณกำลังใส่ลิงก์หน้าแก้ไขโค้ด (Editor)! กรุณากดปุ่ม Deploy > New deployment เพื่อรับลิงก์ Web App ที่ลงท้ายด้วย /exec" 
            };
        }
        if (cleanUrl.includes("script.google.com") && cleanUrl.endsWith("/dev")) {
            return {
                valid: false,
                error: "ลิงก์ที่ลงท้ายด้วย /dev ใช้สำหรับเปิดหน้าสแกนมือถือ (Test Deployment) เท่านั้น ไม่สามารถใช้รับ-ส่งฐานข้อมูลผ่าน API ได้ กรุณาใช้ลิงก์ที่ลงท้ายด้วย /exec ในช่องฐานข้อมูล"
            };
        }
        if (!cleanUrl.startsWith("https://script.google.com/macros/s/")) {
            return { 
                valid: false, 
                error: "รูปแบบ URL ไม่ถูกต้อง ลิงก์ Web App ต้องขึ้นต้นด้วย https://script.google.com/macros/s/... และลงท้ายด้วย /exec" 
            };
        }
        return { valid: true };
    }

    isConfigured() {
        return this.validateUrl(this.scriptUrl).valid;
    }

    /**
     * Send action payload to Google Apps Script Web App
     */
    async sendToGoogle(action, payload = {}) {
        const validation = this.validateUrl(this.scriptUrl);
        if (!validation.valid) {
            throw new Error(validation.error || "ยังไม่ได้ตั้งค่า Google Apps Script Web App URL");
        }

        const requestData = {
            action: action,
            timestamp: new Date().toISOString(),
            ...payload
        };

        // Use text/plain header to bypass CORS preflight restrictions on Google Apps Script
        let response;
        try {
            response = await fetch(this.scriptUrl, {
                method: "POST",
                headers: {
                    "Content-Type": "text/plain;charset=utf-8"
                },
                body: JSON.stringify(requestData)
            });
        } catch (fetchErr) {
            console.error("Fetch Google Apps Script Failed:", fetchErr);
            throw new Error(
                "ไม่สามารถเชื่อมต่อ Google Apps Script ได้ (Network/CORS Error)\n" +
                "สาเหตุที่เป็นไปได้มากที่สุด:\n" +
                "1. ใน Google Apps Script ตั้งค่า 'ผู้มีสิทธิ์เข้าถึง (Who has access)' เป็น 'ฉันเท่านั้น (Only myself)' — ต้องเปลี่ยนเป็น 'ทุกคน (Anyone)'\n" +
                "2. ยังไม่ได้กด Deploy เป็นเวอร์ชันใหม่ หรือยังไม่อนุญาตสิทธิ์ (Authorize access)\n" +
                "3. URL ของ Web App ไม่ถูกต้อง"
            );
        }

        const rawText = await response.text();
        const trimmed = (rawText || "").trim();

        // Try parsing JSON FIRST! Valid JSON responses (e.g. timestamps/IDs like inv_1797640498396) can contain "404" as normal data!
        let result = null;
        let isValidJson = false;
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
            try {
                result = JSON.parse(trimmed);
                isValidJson = true;
            } catch (jsonErr) {
                isValidJson = false;
            }
        }

        if (!isValidJson) {
            // Only treat as Google HTML error page when response is NOT valid JSON
            const isHtml = trimmed.startsWith("<") || /<html|<body|<title/i.test(trimmed);
            if (response.status === 404 || (isHtml && (trimmed.includes("ขออภัย ไฟล์ที่คุณร้องขอไม่มีอยู่") || trimmed.includes("ไม่พบเพจ") || /Error 404|404\.\s*That’s an error|404 Not Found/i.test(trimmed)))) {
                throw new Error("Google แจ้งว่า 'ไม่พบเพจ/ไฟล์นี้' (404 Not Found) — Web App URL นี้ไม่มีอยู่ในระบบ Google แล้ว (อาจมีการลบหรือ Deploy ใหม่ กรุณาคัดลอก Web App URL ล่าสุดจากหน้า Deploy มาวางใหม่อีกครั้ง)");
            }
            if (isHtml && (trimmed.includes("accounts.google.com") || trimmed.includes("ServiceLogin") || trimmed.includes("เข้าสู่ระบบ"))) {
                throw new Error("Google ปฏิเสธการเข้าถึง (Requires Login) — เกิดจากในขั้นตอน Deploy ตั้งค่า 'ผู้มีสิทธิ์เข้าถึง (Who has access)' เป็น 'ฉันเท่านั้น' ให้เข้าไปเปลี่ยนเป็น 'ทุกคน (Anyone)'");
            }
            console.error("Invalid JSON from Google:", rawText);
            throw new Error(`เซิร์ฟเวอร์ Google ตอบกลับข้อความที่ไม่ใช่ JSON: "${trimmed.substring(0, 120)}..." กรุณาตรวจสอบโค้ดใน Apps Script`);
        }

        if (result && result.status === "error") {
            throw new Error(result.message || "เกิดข้อผิดพลาดในการประมวลผลบน Google");
        }

        return result;
    }

    /**
     * Format & enrich order payload for Google Sheets
     */
    formatOrderPayload(order) {
        if (!order) return {};
        const orderTypeMap = {
            "dine-in": "ทานที่ร้าน",
            "takeaway": "สั่งกลับบ้าน",
            "delivery": "เดลิเวอรี"
        };

        const subtotal = (order.totals && order.totals.subtotal !== undefined && !isNaN(Number(order.totals.subtotal)))
            ? Number(order.totals.subtotal)
            : (order.subtotal !== undefined && !isNaN(Number(order.subtotal))
                ? Number(order.subtotal)
                : (order.items || []).reduce((s, i) => s + ((Number(i.price) || Number(i.basePrice) || 0) * (Number(i.qty) || 1)), 0));

        const discountAmount = order.totals
            ? (Number(order.totals.discountAmount || 0) + Number(order.totals.redeemDiscountAmount || 0))
            : (order.discountAmount !== undefined && !isNaN(Number(order.discountAmount))
                ? Number(order.discountAmount)
                : (order.discount !== undefined ? (typeof order.discount === "object" ? Number(order.discount.value || 0) : Number(order.discount || 0)) : 0));

        const grandTotal = (order.totals && order.totals.grandTotal !== undefined && !isNaN(Number(order.totals.grandTotal)))
            ? Number(order.totals.grandTotal)
            : (order.grandTotal !== undefined && !isNaN(Number(order.grandTotal))
                ? Number(order.grandTotal)
                : (order.total !== undefined && !isNaN(Number(order.total))
                    ? Number(order.total)
                    : Math.max(0, subtotal - discountAmount)));

        const itemCount = (order.totals && (order.totals.totalItemCount !== undefined || order.totals.itemsCount !== undefined))
            ? Number(order.totals.totalItemCount !== undefined ? order.totals.totalItemCount : order.totals.itemsCount)
            : (order.itemCount !== undefined && !isNaN(Number(order.itemCount))
                ? Number(order.itemCount)
                : (order.items || []).reduce((s, i) => s + (Number(i.qty) || 1), 0));

        let payMethodRaw = "";
        if (order.payment && typeof order.payment === "object") {
            payMethodRaw = order.payment.method || order.payment.name || "";
        } else if (typeof order.payment === "string") {
            payMethodRaw = order.payment;
        } else if (order.paymentMethod) {
            payMethodRaw = order.paymentMethod;
        }
        payMethodRaw = String(payMethodRaw || "เงินสด").trim();
        const payLower = payMethodRaw.toLowerCase();

        let payMethodTh = payMethodRaw;
        if (payLower.includes("cash") || payMethodRaw.includes("เงินสด")) {
            payMethodTh = "เงินสด";
        } else if (payLower.includes("promptpay") || payMethodRaw.includes("โอน") || payMethodRaw.includes("สแกน") || payLower.includes("transfer") || payLower.includes("qr")) {
            payMethodTh = "โอนเงิน (PromptPay)";
        } else if (payLower.includes("card") || payMethodRaw.includes("บัตร") || payLower.includes("credit") || payLower.includes("edc")) {
            payMethodTh = "บัตรเครดิต";
        } else if (payLower.includes("lineman")) {
            payMethodTh = "Lineman";
        } else if (payLower.includes("grab")) {
            payMethodTh = "GrabFood";
        } else if (payLower.includes("shopee")) {
            payMethodTh = "ShopeeFood";
        } else if (payLower.includes("robinhood")) {
            payMethodTh = "Robinhood";
        } else if (payMethodRaw.includes("รัฐ") || payLower.includes("half") || payLower.includes("gov")) {
            payMethodTh = "โครงการรัฐ";
        }

        const itemsSummary = (order.items || []).map(i => {
            let optText = "";
            if (i.selectedOptions && Array.isArray(i.selectedOptions) && i.selectedOptions.length > 0) {
                const optNames = [];
                for (const opt of i.selectedOptions) {
                    if (!opt) continue;
                    if (typeof opt === "string") {
                        const s = opt.trim();
                        if (s) optNames.push(s);
                    } else {
                        const n = (opt.choiceName || opt.name || opt.title || opt.label || "").trim();
                        if (n) {
                            const extra = (opt.priceExtra && Number(opt.priceExtra) > 0) ? ` (+${opt.priceExtra}฿)` : "";
                            optNames.push(`${n}${extra}`);
                        }
                    }
                }
                if (optNames.length > 0) {
                    optText = ` (${optNames.join(", ")})`;
                }
            }
            return `${i.name || 'สินค้า'}${optText} x${i.qty || 1}`;
        }).join(", ");

        const curUser = (typeof store !== 'undefined' && store.getCurrentUser) ? store.getCurrentUser() : null;
        const username = order.username || 
                         (order.cashier ? (order.cashier.email || order.cashier.username || order.cashier.displayName) : "") || 
                         (curUser ? (curUser.email || curUser.username || curUser.displayName) : "") || 
                         "-";

        return {
            ...order,
            orderTypeTh: orderTypeMap[order.orderType] || order.orderType || "ทานที่ร้าน",
            subtotal: subtotal,
            discountAmount: discountAmount,
            grandTotal: grandTotal,
            itemCount: itemCount,
            paymentMethodTh: payMethodTh,
            itemsSummary: itemsSummary,
            username: username
        };
    }

    /**
     * Sync single sale order to Google Sheets
     */
    async syncOrder(order) {
        if (!this.isConfigured()) return null;
        try {
            const payload = this.formatOrderPayload(order);
            return await this.sendToGoogle("SYNC_ORDER", { order: payload });
        } catch (err) {
            console.error("Google Sync Order Error:", err);
            return null;
        }
    }

    /**
     * Sync multiple sale orders batch to Google Sheets
     */
    async syncBatchOrders(orders) {
        if (!this.isConfigured()) {
            throw new Error("ยังไม่ได้ตั้งค่า Google Apps Script Web App URL");
        }
        const payloadList = (orders || []).map(o => this.formatOrderPayload(o));
        try {
            return await this.sendToGoogle("SYNC_BATCH_ORDERS", { orders: payloadList });
        } catch (err) {
            console.warn("SYNC_BATCH_ORDERS failed, falling back to sequential SYNC_ORDER...", err);
            // Fallback: Loop SYNC_ORDER if deployed Web App is older version
            let successCount = 0;
            for (const singleOrder of payloadList) {
                try {
                    await this.sendToGoogle("SYNC_ORDER", { order: singleOrder });
                    successCount++;
                } catch (singleErr) {
                    console.error("Fallback single order sync failed:", singleErr);
                }
            }
            if (successCount > 0) {
                return {
                    status: "success",
                    message: `ซิงค์ข้อมูลรายการขายสำเร็จ ${successCount}/${payloadList.length} บิล (ผ่านโหมดสำรอง)`
                };
            }
            throw err;
        }
    }

    /**
     * Replace all orders in Google Sheets with clean verified orders data
     */
    async syncReplaceAllOrders(orders) {
        if (!this.isConfigured()) {
            throw new Error("ยังไม่ได้ตั้งค่า Google Apps Script Web App URL");
        }
        const payloadList = (orders || []).map(o => this.formatOrderPayload(o));
        try {
            return await this.sendToGoogle("SYNC_REPLACE_ALL_ORDERS", { orders: payloadList });
        } catch (err) {
            console.warn("SYNC_REPLACE_ALL_ORDERS failed, falling back to sequential SYNC_ORDER...", err);
            // Fallback: Loop SYNC_ORDER if deployed Web App is older version
            let successCount = 0;
            for (const singleOrder of payloadList) {
                try {
                    await this.sendToGoogle("SYNC_ORDER", { order: singleOrder });
                    successCount++;
                } catch (singleErr) {
                    console.error("Fallback single order sync failed:", singleErr);
                }
            }
            if (successCount > 0) {
                return {
                    status: "success",
                    message: `ซิงค์ข้อมูลรายการขายสำเร็จ ${successCount}/${payloadList.length} บิล (ผ่านโหมดสำรอง)`
                };
            }
            throw err;
        }
    }

    /**
     * Delete single order from Google Sheets ("รายการขาย")
     */
    async deleteOrder(orderId) {
        if (!this.isConfigured()) return null;
        try {
            return await this.sendToGoogle("DELETE_ORDER", { orderId: orderId });
        } catch (err) {
            console.warn("DELETE_ORDER failed, falling back to syncReplaceAllOrders...", err);
            if (typeof store !== 'undefined' && store.orders) {
                return await this.syncReplaceAllOrders(store.orders);
            }
            return null;
        }
    }

    /**
     * Delete batch orders from Google Sheets ("รายการขาย")
     */
    async deleteBatchOrders(orderIds = []) {
        if (!this.isConfigured()) return null;
        try {
            return await this.sendToGoogle("DELETE_BATCH_ORDERS", { orderIds: orderIds });
        } catch (err) {
            console.warn("DELETE_BATCH_ORDERS failed, falling back to syncReplaceAllOrders...", err);
            if (typeof store !== 'undefined' && store.orders) {
                return await this.syncReplaceAllOrders(store.orders);
            }
            return null;
        }
    }

    /**
     * Trigger Google Sheets to format & repair headers ('ยอดสุทธิ' & 'วิธีการชำระ')
     */
    async fixSheetHeaders() {
        if (!this.isConfigured()) {
            throw new Error("ยังไม่ได้ตั้งค่า Google Apps Script Web App URL");
        }
        try {
            return await this.sendToGoogle("FIX_SHEET_HEADERS");
        } catch (err) {
            console.error("Google Fix Sheet Headers Error:", err);
            throw err;
        }
    }

    /**
     * Remove duplicate order rows on Google Sheets
     */
    async cleanupDuplicates(orders = []) {
        if (!this.isConfigured()) {
            throw new Error("ยังไม่ได้ตั้งค่า Google Apps Script Web App URL");
        }
        try {
            return await this.sendToGoogle("CLEANUP_DUPLICATES");
        } catch (err) {
            console.warn("CLEANUP_DUPLICATES failed, trying SYNC_REPLACE_ALL_ORDERS fallback...", err);
            if (orders && orders.length > 0) {
                try {
                    return await this.syncReplaceAllOrders(orders);
                } catch (replaceErr) {
                    console.warn("SYNC_REPLACE_ALL_ORDERS fallback failed:", replaceErr);
                }
            }
            try {
                return await this.sendToGoogle("FIX_SHEET_HEADERS");
            } catch (fixErr) {
                throw err;
            }
        }
    }

    /**
     * Upload full POS database snapshot to Google Drive & Sheets
     */
    async syncAllData(store) {
        const fullBackup = {
            shopInfo: store.shopInfo,
            categories: store.categories,
            products: store.products,
            orders: store.orders,
            heldBills: store.heldBills,
            productOptions: store.productOptions || [],
            theme: store.theme,
            staffList: store.staffList || [],
            holidays: store.holidays || {},
            rosterSchedules: store.rosterSchedules || {},
            rosterSettings: store.rosterSettings || {},
            expenseInvoices: store.expenseInvoices || [],
            holdingInvoices: store.holdingInvoices || [],
            vendorProfiles: store.vendorProfiles || [],
            exportedAt: new Date().toISOString()
        };

        return await this.sendToGoogle("SYNC_ALL", { data: fullBackup });
    }

    /**
     * Sync single accounting entry to Google Sheets ("รายการบัญชี")
     */
    async syncAccountingEntry(entry) {
        if (!this.isConfigured()) return null;
        try {
            return await this.sendToGoogle("SYNC_ACCOUNTING_ENTRY", { entry: entry });
        } catch (err) {
            console.error("Google Sync Accounting Entry Error:", err);
            throw err;
        }
    }

    /**
     * Sync batch accounting entries to Google Sheets ("รายการบัญชี")
     */
    async syncBatchAccountingEntries(entries) {
        if (!this.isConfigured()) return null;
        try {
            return await this.sendToGoogle("SYNC_BATCH_ACCOUNTING", { entries: entries });
        } catch (err) {
            console.error("Google Sync Batch Accounting Error:", err);
            throw err;
        }
    }

    /**
     * Sync daily shift settlement data to Google Sheets ("รายได้หน้าร้าน" & "รายการบัญชี")
     */
    async syncDailySettlement(settlement) {
        if (!this.isConfigured()) return null;
        try {
            return await this.sendToGoogle("SYNC_DAILY_SETTLEMENT", { settlement: settlement });
        } catch (err) {
            console.error("Google Sync Daily Settlement Error:", err);
            throw err;
        }
    }

    /**
     * Sync single expense invoice / receipt / advance slip to Google Sheets ("ใบเสร็จและใบกำกับภาษี" & "รายการบัญชี")
     * Strips redundant originalImageData (and imageData if already uploaded to Drive and not modified) to minimize payload size
     */
    async syncExpenseInvoice(invoice) {
        if (!this.isConfigured() || !invoice) return null;
        try {
            const payloadInv = { ...invoice };
            delete payloadInv.originalImageData;
            if ((payloadInv.fileUrl || payloadInv.imageFileUrl) && payloadInv.imageData && !payloadInv.reuploadImage) {
                // Image already uploaded to Google Drive (e.g. from Mobile Holding); skip resending heavy Base64
                delete payloadInv.imageData;
            }
            return await this.sendToGoogle("SYNC_EXPENSE_INVOICE", { invoice: payloadInv });
        } catch (err) {
            console.error("Google Sync Expense Invoice Error:", err);
            throw err;
        }
    }

    /**
     * Batch-confirm and sync multiple verified Holding invoices to Google Sheets ("ใบเสร็จและใบกำกับภาษี" & "รายการบัญชี") in 1 round-trip
     */
    async syncBatchExpenseInvoices(invoices) {
        if (!this.isConfigured() || !Array.isArray(invoices) || invoices.length === 0) return null;
        try {
            const liteInvoices = invoices.map(inv => {
                const copy = { ...inv, skipPdf: true };
                delete copy.originalImageData;
                if ((copy.fileUrl || copy.imageFileUrl) && copy.imageData && !copy.reuploadImage) {
                    delete copy.imageData;
                }
                return copy;
            });
            return await this.sendToGoogle("BATCH_CONFIRM_HOLDING_INVOICES", { invoices: liteInvoices });
        } catch (err) {
            console.error("Google Sync Batch Expense Invoices Error:", err);
            throw err;
        }
    }

    /**
     * Save/Upload Invoice Voucher PDF to Google Drive Folder (1NIFW5qDDv7K2MQy119tKpYQKfX919IDx)
     */
    async syncInvoicePdf(pdfPayload) {
        if (!this.isConfigured()) return null;
        try {
            return await this.sendToGoogle("SAVE_INVOICE_PDF", pdfPayload);
        } catch (err) {
            console.error("Google Sync Save Invoice PDF Error:", err);
            throw err;
        }
    }

    /**
     * Sync all expense invoices to Google Sheets
     */
    async syncAllExpenseInvoices(invoices) {
        if (!this.isConfigured()) return null;
        try {
            return await this.sendToGoogle("SYNC_ALL_EXPENSES", { invoices: invoices });
        } catch (err) {
            console.error("Google Sync All Expense Invoices Error:", err);
            throw err;
        }
    }

    /**
     * Fetch all expense invoices from Google Sheets ("ใบเสร็จและใบกำกับภาษี")
     */
    async fetchExpenseInvoices() {
        if (!this.isConfigured()) {
            return { status: "error", message: "ยังไม่ได้เชื่อมต่อ Google Apps Script Web App" };
        }
        try {
            return await this.sendToGoogle("FETCH_EXPENSE_INVOICES", {});
        } catch (err) {
            console.error("Google Sync Fetch Expense Invoices Error:", err);
            throw err;
        }
    }

    /**
     * Save single raw/holding invoice to Cloud Holding Queue ("คิวพักใบเสร็จ (Holding)")
     */
    async saveHoldingInvoice(invoice) {
        if (!this.isConfigured() || !invoice) return null;
        try {
            const payloadInv = { ...invoice };
            delete payloadInv.originalImageData;
            if ((payloadInv.fileUrl || payloadInv.imageFileUrl) && payloadInv.imageData && !payloadInv.reuploadImage) {
                delete payloadInv.imageData;
            }
            return await this.sendToGoogle("SAVE_HOLDING_INVOICE", { invoice: payloadInv });
        } catch (err) {
            console.warn("Google Sync Save Holding Invoice Error:", err);
            return null;
        }
    }

    /**
     * Save batch raw/holding invoices to Cloud Holding Queue ("คิวพักใบเสร็จ (Holding)")
     */
    async saveBatchHoldingInvoices(invoices) {
        if (!this.isConfigured()) return null;
        try {
            const liteInvoices = (invoices || []).map(inv => {
                const copy = { ...inv };
                delete copy.originalImageData;
                return copy;
            });
            return await this.sendToGoogle("SAVE_BATCH_HOLDING_INVOICES", { invoices: liteInvoices });
        } catch (err) {
            console.warn("Google Sync Batch Holding Invoices Error:", err);
            return null;
        }
    }

    /**
     * Fetch all holding invoices from Cloud Holding Queue ("คิวพักใบเสร็จ (Holding)")
     */
    async fetchHoldingInvoices() {
        if (!this.isConfigured()) return { status: "error", holdingInvoices: [] };
        try {
            return await this.sendToGoogle("FETCH_HOLDING_INVOICES", {});
        } catch (err) {
            console.warn("Google Sync Fetch Holding Invoices Error:", err);
            return { status: "error", holdingInvoices: [] };
        }
    }

    /**
     * Delete holding invoice from Cloud Holding Queue ("คิวพักใบเสร็จ (Holding)")
     */
    async deleteHoldingInvoice(id) {
        if (!this.isConfigured() || !id) return null;
        try {
            return await this.sendToGoogle("DELETE_HOLDING_INVOICE", { id: id });
        } catch (err) {
            console.warn("Google Sync Delete Holding Invoice Error:", err);
            return null;
        }
    }

    /**
     * Delete an expense invoice and its linked accounting entry across both Google Sheets tabs:
     * 1) "ใบเสร็จและใบกำกับภาษี"
     * 2) "รายการบัญชี"
     * 3) "คิวพักใบเสร็จ (Holding)"
     */
    async deleteExpenseInvoice(invoiceOrId) {
        if (!this.isConfigured() || !invoiceOrId) return null;
        const inv = typeof invoiceOrId === "object" ? invoiceOrId : { id: String(invoiceOrId) };
        const cleanPayload = {
            id: inv.id || inv.uniqueId || "",
            uniqueId: inv.id || inv.uniqueId || "",
            docNumber: inv.docNumber || "",
            companyName: inv.companyName || inv.title || "",
            totalAmount: Number(inv.totalAmount !== undefined ? inv.totalAmount : (inv.amount || 0)),
            docDate: inv.docDate || inv.date || "",
            paymentMethod: inv.paymentMethod || inv.type || ""
        };
        try {
            return await this.sendToGoogle("DELETE_EXPENSE_INVOICE", {
                invoice: cleanPayload,
                ...cleanPayload
            });
        } catch (err) {
            console.warn("DELETE_EXPENSE_INVOICE fallback to DELETE_ACCOUNTING_ENTRY & DELETE_HOLDING_INVOICE...", err);
            try {
                if (cleanPayload.id) {
                    await this.sendToGoogle("DELETE_ACCOUNTING_ENTRY", { uniqueId: cleanPayload.id, ...cleanPayload });
                    await this.sendToGoogle("DELETE_HOLDING_INVOICE", { id: cleanPayload.id });
                }
            } catch (e2) {}
            return null;
        }
    }

    /**
     * Fetch all vendor profiles from Google Sheets ("ข้อมูลร้านค้า")
     */
    async fetchVendorProfiles() {
        if (!this.isConfigured()) {
            return { status: "error", message: "ยังไม่ได้เชื่อมต่อ Google Apps Script Web App" };
        }
        try {
            return await this.sendToGoogle("FETCH_VENDOR_PROFILES", {});
        } catch (err) {
            console.error("Google Sync Fetch Vendor Profiles Error:", err);
            throw err;
        }
    }

    /**
     * Sync single vendor profile to Google Sheets ("ข้อมูลร้านค้า") without duplicates
     */
    async syncVendorProfile(vendor) {
        if (!this.isConfigured()) return null;
        try {
            return await this.sendToGoogle("SYNC_VENDOR_PROFILE", { vendor: vendor });
        } catch (err) {
            console.error("Google Sync Vendor Profile Error:", err);
            return null;
        }
    }

    /**
     * Sync batch vendor profiles to Google Sheets ("ข้อมูลร้านค้า") without duplicates
     */
    async syncAllVendorProfiles(vendors) {
        if (!this.isConfigured()) return null;
        try {
            return await this.sendToGoogle("SYNC_BATCH_VENDORS", { vendors: vendors || [] });
        } catch (err) {
            console.error("Google Sync Batch Vendor Profiles Error:", err);
            throw err;
        }
    }

    /**
     * Fetch all accounting entries from Google Sheets ("รายการบัญชี")
     */
    async fetchAccountingEntries() {
        if (!this.isConfigured()) {
            return { status: "error", message: "ยังไม่ได้เชื่อมต่อ Google Apps Script Web App" };
        }
        try {
            return await this.sendToGoogle("FETCH_ACCOUNTING_ENTRIES", {});
        } catch (err) {
            console.error("Google Sync Fetch Accounting Entries Error:", err);
            throw err;
        }
    }

    /**
     * Delete an accounting entry from Google Sheets ("รายการบัญชี" & linked "ใบเสร็จและใบกำกับภาษี")
     */
    async deleteAccountingEntry(uniqueId, entryObj = null) {
        if (!this.isConfigured()) return null;
        try {
            const uId = (typeof uniqueId === "object" && uniqueId !== null) 
                ? (uniqueId.uniqueId || uniqueId.id || "") 
                : String(uniqueId || "");
            const obj = (typeof uniqueId === "object" && uniqueId !== null) 
                ? uniqueId 
                : (entryObj && typeof entryObj === "object" ? entryObj : {});
            const extra = {
                id: uId,
                uniqueId: uId,
                docNumber: obj.docNumber || "",
                title: obj.title || obj.companyName || "",
                companyName: obj.title || obj.companyName || "",
                cashAmount: Number(obj.cashAmount || 0),
                transferAmount: Number(obj.transferAmount || 0),
                creditAmount: Number(obj.creditAmount || 0),
                totalAmount: Number(obj.totalAmount !== undefined ? obj.totalAmount : (Number(obj.cashAmount || 0) + Number(obj.transferAmount || 0) + Number(obj.creditAmount || 0))),
                date: obj.date || obj.docDate || "",
                type: obj.type || obj.paymentMethod || "",
                isPayroll: Boolean(obj.isPayroll || /^PAY_/i.test(uId))
            };
            return await this.sendToGoogle("DELETE_ACCOUNTING_ENTRY", { uniqueId: uId, ...extra });
        } catch (err) {
            console.error("Google Sync Delete Accounting Entry Error:", err);
            throw err;
        }
    }

    /**
     * Setup & Fix columns and formatting for Sheet "รายการบัญชี"
     */
    async setupAccountingSheet() {
        if (!this.isConfigured()) {
            throw new Error("ยังไม่ได้ตั้งค่า Google Apps Script Web App URL");
        }
        return await this.sendToGoogle("SETUP_ACCOUNTING_SHEET", {});
    }

    /**
     * Setup all 9 Master and Transaction sheets on Google Sheets
     */
    async setupAllMasterSheets() {
        if (!this.isConfigured()) {
            throw new Error("ยังไม่ได้ตั้งค่า Google Apps Script Web App URL");
        }
        return await this.sendToGoogle("SETUP_ALL_MASTER_SHEETS", {});
    }

    /**
     * Sync Members & Loyalty points to Google Sheets ("สมาชิกและแต้มสะสม")
     */
    async syncMembers(members) {
        if (!this.isConfigured()) return null;
        try {
            return await this.sendToGoogle("SYNC_MEMBERS", { members: members });
        } catch (err) {
            console.error("Google Sync Members Error:", err);
            throw err;
        }
    }

    /**
     * Sync Products & Inventory to Google Sheets ("เมนูสินค้าและสต็อก")
     */
    async syncProducts(products, categories) {
        if (!this.isConfigured()) return null;
        try {
            return await this.sendToGoogle("SYNC_PRODUCTS", { products: products, categories: categories });
        } catch (err) {
            console.error("Google Sync Products Error:", err);
            throw err;
        }
    }

    /**
     * Fetch Products & Categories from Google Sheets ("เมนูสินค้าและสต็อก") for Real-Time Multi-Device Sync
     */
    async fetchProducts() {
        if (!this.isConfigured()) return { status: "error", message: "ยังไม่ได้ตั้งค่า Google Apps Script Web App URL" };
        try {
            return await this.sendToGoogle("FETCH_PRODUCTS", {});
        } catch (err) {
            console.warn("Google Fetch Products Error:", err);
            throw err;
        }
    }

    /**
     * Sync Product Options to Google Sheets ("ตัวเลือกสินค้า")
     */
    async syncProductOptions(productOptions) {
        if (!this.isConfigured()) return null;
        try {
            return await this.sendToGoogle("SYNC_PRODUCT_OPTIONS", { productOptions: productOptions });
        } catch (err) {
            console.error("Google Sync Product Options Error:", err);
            throw err;
        }
    }

    /**
     * Sync Staff & Shop Bank Accounts to Google Sheets ("รายชื่อพนักงานและบัญชีร้าน")
     */
    async syncStaffAndBanks(staffList, shopBankAccounts) {
        if (!this.isConfigured()) return null;
        try {
            return await this.sendToGoogle("SYNC_STAFF_AND_BANKS", { staffList: staffList, shopBankAccounts: shopBankAccounts });
        } catch (err) {
            console.error("Google Sync Staff & Banks Error:", err);
            throw err;
        }
    }

    /**
     * Sync All Master Data (Members, Products, Options, Staff, Banks, Vendors) at once
     */
    async syncAllMasterData(store) {
        if (!this.isConfigured()) {
            throw new Error("ยังไม่ได้ตั้งค่า Google Apps Script Web App URL");
        }
        const st = store || window.posStore;
        if (!st) throw new Error("ไม่พบข้อมูล Store ของระบบ POS");
        return await this.sendToGoogle("SYNC_MASTER_DATA_ALL", {
            members: st.members || [],
            products: st.products || [],
            categories: st.categories || [],
            productOptions: st.productOptions || [],
            staffList: st.staffList || [],
            shopBankAccounts: st.shopBankAccounts || [],
            vendors: st.getVendorProfiles ? st.getVendorProfiles() : (st.vendorProfiles || [])
        });
    }



    /**
     * Check and fetch destination details from Google Apps Script Web App (Spreadsheet name, URL, sheet tabs, drive folders)
     */
    async getDestinationInfo() {
        if (!this.isConfigured()) {
            throw new Error("ยังไม่ได้ตั้งค่า Google Apps Script Web App URL");
        }
        return await this.sendToGoogle("GET_INFO");
    }

    /**
     * Open Destination Info Modal and fetch real-time metadata
     */
    async showDestinationModal() {
        const modal = document.getElementById("modal-google-destination-info");
        if (!modal) return;
        modal.classList.remove("hidden");

        // Auto-sync with input in settings if present
        const inputUrlEl = document.getElementById("set-google-script-url");
        if (inputUrlEl && inputUrlEl.value.trim() && inputUrlEl.value.trim() !== this.scriptUrl) {
            this.setScriptUrl(inputUrlEl.value.trim());
        }

        const banner = document.getElementById("dest-status-banner");
        const titleEl = document.getElementById("dest-status-title");
        const descEl = document.getElementById("dest-status-desc");
        const iconEl = banner ? banner.querySelector(".dest-status-icon") : null;
        const nameEl = document.getElementById("dest-spreadsheet-name");
        const urlDisplayEl = document.getElementById("dest-script-url-display");
        const openSheetBtn = document.getElementById("dest-btn-open-sheet");
        const tabAccounting = document.getElementById("dest-tab-status-accounting");
        const tabInvoices = document.getElementById("dest-tab-status-invoices");
        const tabSettlement = document.getElementById("dest-tab-status-settlement");
        const tabOrders = document.getElementById("dest-tab-status-orders");
        const tabBackup = document.getElementById("dest-tab-status-backup");
        const tabMembers = document.getElementById("dest-tab-status-members");
        const tabProducts = document.getElementById("dest-tab-status-products");
        const tabOptions = document.getElementById("dest-tab-status-options");
        const tabStaff = document.getElementById("dest-tab-status-staff");
        const tabVendors = document.getElementById("dest-tab-status-vendors");

        if (urlDisplayEl) {
            urlDisplayEl.textContent = this.scriptUrl || "(ยังไม่ได้ระบุ)";
        }

        const urlValidation = this.validateUrl(this.scriptUrl);
        if (!urlValidation.valid) {
            if (banner) banner.className = "dest-alert-banner warning";
            if (iconEl) iconEl.innerHTML = '<i data-lucide="alert-triangle" class="text-warning"></i>';
            if (titleEl) titleEl.textContent = "ลิงก์ Web App URL ไม่ถูกต้อง";
            if (descEl) descEl.innerHTML = `<span style="color: #b45309; font-weight: 500;">${urlValidation.error}</span><br><small class="text-muted mt-1" style="display: block;">กรุณาไปที่เมนู <strong>ตั้งค่าระบบ > เชื่อมต่อ Google Drive และ Google Sheets</strong> เพื่อตรวจสอบและบันทึก URL</small>`;
            if (nameEl) nameEl.textContent = "ยังไม่ได้เชื่อมต่อ";
            if (openSheetBtn) {
                openSheetBtn.classList.add("disabled");
                openSheetBtn.removeAttribute("href");
            }
            if (tabAccounting) tabAccounting.innerHTML = '<span class="text-muted text-xs">ยังไม่เชื่อมต่อ</span>';
            if (tabInvoices) tabInvoices.innerHTML = '<span class="text-muted text-xs">ยังไม่เชื่อมต่อ</span>';
            if (tabSettlement) tabSettlement.innerHTML = '<span class="text-muted text-xs">ยังไม่เชื่อมต่อ</span>';
            if (tabOrders) tabOrders.innerHTML = '<span class="text-muted text-xs">ยังไม่เชื่อมต่อ</span>';
            if (tabBackup) tabBackup.innerHTML = '<span class="text-muted text-xs">ยังไม่เชื่อมต่อ</span>';
            if (tabMembers) tabMembers.innerHTML = '<span class="text-muted text-xs">ยังไม่เชื่อมต่อ</span>';
            if (tabProducts) tabProducts.innerHTML = '<span class="text-muted text-xs">ยังไม่เชื่อมต่อ</span>';
            if (tabOptions) tabOptions.innerHTML = '<span class="text-muted text-xs">ยังไม่เชื่อมต่อ</span>';
            if (tabStaff) tabStaff.innerHTML = '<span class="text-muted text-xs">ยังไม่เชื่อมต่อ</span>';
            if (tabVendors) tabVendors.innerHTML = '<span class="text-muted text-xs">ยังไม่เชื่อมต่อ</span>';
            if (window.lucide) window.lucide.createIcons();
            return;
        }

        // Loading state
        if (banner) banner.className = "dest-alert-banner";
        if (iconEl) iconEl.innerHTML = '<i data-lucide="loader-2" class="spin text-primary"></i>';
        if (titleEl) titleEl.textContent = "กำลังเชื่อมต่อเพื่อตรวจสอบปลายทาง...";
        if (descEl) descEl.textContent = "กำลังส่งคำขอตรวจสอบไปยัง Google Apps Script Web App";
        if (nameEl) nameEl.textContent = "กำลังโหลดข้อมูลจาก Google Sheets...";
        if (openSheetBtn) openSheetBtn.classList.add("disabled");
        if (window.lucide) window.lucide.createIcons();

        try {
            const startTime = Date.now();
            const res = await this.getDestinationInfo();
            const latency = Date.now() - startTime;

            if (banner) banner.className = "dest-alert-banner connected";
            if (iconEl) iconEl.innerHTML = '<i data-lucide="check-circle" class="text-success"></i>';
            if (titleEl) titleEl.textContent = `เชื่อมต่อ Google Sheets สำเร็จ! (${latency}ms)`;
            if (descEl) descEl.textContent = "ระบบสามารถส่งและบันทึกข้อมูลลง Google Drive & Google Sheets ได้สมบูรณ์ 100%";

            const sheetName = res.spreadsheetName || "SMART POS DATABASE (Google Sheets)";
            if (nameEl) nameEl.textContent = sheetName;

            if (res.spreadsheetUrl && openSheetBtn) {
                openSheetBtn.href = res.spreadsheetUrl;
                openSheetBtn.classList.remove("disabled");
                openSheetBtn.title = `คลิกเพื่อเปิดดูไฟล์: ${sheetName}`;
            }

            const tabs = res.sheetTabs || [];
            if (tabAccounting) {
                const exists = tabs.includes("รายการบัญชี") || tabs.includes("บัญชีรวม");
                tabAccounting.className = exists ? "badge badge-success" : "badge badge-info";
                tabAccounting.innerHTML = exists ? '<i data-lucide="check"></i> มีแท็บแล้ว' : '<i data-lucide="sparkles"></i> จะสร้างอัตโนมัติ';
            }
            if (tabInvoices) {
                const exists = tabs.includes("ใบเสร็จและใบกำกับภาษี");
                tabInvoices.className = exists ? "badge badge-success" : "badge badge-info";
                tabInvoices.innerHTML = exists ? '<i data-lucide="check"></i> มีแท็บแล้ว' : '<i data-lucide="sparkles"></i> จะสร้างอัตโนมัติ';
            }
            if (tabSettlement) {
                const exists = tabs.includes("รายได้หน้าร้าน");
                tabSettlement.className = exists ? "badge badge-success" : "badge badge-info";
                tabSettlement.innerHTML = exists ? '<i data-lucide="check"></i> มีแท็บแล้ว' : '<i data-lucide="sparkles"></i> จะสร้างอัตโนมัติ';
            }
            if (tabOrders) {
                const exists = tabs.includes("รายการขาย") || tabs.includes("Orders");
                tabOrders.className = exists ? "badge badge-success" : "badge badge-info";
                tabOrders.innerHTML = exists ? '<i data-lucide="check"></i> มีแท็บแล้ว' : '<i data-lucide="sparkles"></i> จะสร้างอัตโนมัติ';
            }
            if (tabBackup) {
                const exists = tabs.includes("POS_BACKUP");
                tabBackup.className = exists ? "badge badge-warning" : "badge badge-info";
                tabBackup.innerHTML = exists ? '<i data-lucide="check"></i> มีแท็บแล้ว' : '<i data-lucide="sparkles"></i> จะสร้างอัตโนมัติ';
            }
            if (tabMembers) {
                const exists = tabs.includes("สมาชิกและแต้มสะสม");
                tabMembers.className = exists ? "badge badge-success" : "badge badge-info";
                tabMembers.innerHTML = exists ? '<i data-lucide="check"></i> มีแท็บแล้ว' : '<i data-lucide="sparkles"></i> จะสร้างอัตโนมัติ';
            }
            if (tabProducts) {
                const exists = tabs.includes("เมนูสินค้าและสต็อก");
                tabProducts.className = exists ? "badge badge-success" : "badge badge-info";
                tabProducts.innerHTML = exists ? '<i data-lucide="check"></i> มีแท็บแล้ว' : '<i data-lucide="sparkles"></i> จะสร้างอัตโนมัติ';
            }
            if (tabOptions) {
                const exists = tabs.includes("ตัวเลือกสินค้า");
                tabOptions.className = exists ? "badge badge-success" : "badge badge-info";
                tabOptions.innerHTML = exists ? '<i data-lucide="check"></i> มีแท็บแล้ว' : '<i data-lucide="sparkles"></i> จะสร้างอัตโนมัติ';
            }
            if (tabStaff) {
                const exists = tabs.includes("รายชื่อพนักงานและบัญชีร้าน");
                tabStaff.className = exists ? "badge badge-success" : "badge badge-info";
                tabStaff.innerHTML = exists ? '<i data-lucide="check"></i> มีแท็บแล้ว' : '<i data-lucide="sparkles"></i> จะสร้างอัตโนมัติ';
            }
            if (tabVendors) {
                const exists = tabs.includes("ข้อมูลร้านค้า");
                tabVendors.className = exists ? "badge badge-success" : "badge badge-info";
                tabVendors.innerHTML = exists ? '<i data-lucide="check"></i> มีแท็บแล้ว' : '<i data-lucide="sparkles"></i> จะสร้างอัตโนมัติ';
            }

        } catch (err) {
            console.warn("Destination query error:", err);
            if (banner) banner.className = "dest-alert-banner error";
            if (iconEl) iconEl.innerHTML = '<i data-lucide="alert-circle" class="text-danger"></i>';
            if (titleEl) titleEl.textContent = "เชื่อมต่อกับ Google Apps Script ไม่สำเร็จ";
            if (descEl) descEl.innerHTML = `
                <div style="font-size: 0.8rem; line-height: 1.4; color: #991b1b; margin-top: 3px;">
                    <strong>ข้อผิดพลาด:</strong> ${err.message.replace(/\n/g, '<br>')}
                </div>
                <div class="mt-2 p-2 bg-white rounded border text-xs text-dark" style="color: #1e293b; border-radius: 6px; margin-top: 6px;">
                    <strong>💡 วิธีแก้ไขที่ได้ผลที่สุด:</strong><br>
                    1. ในหน้า Google Apps Script กด <strong>Deploy (การทำให้ใช้งานได้)</strong> ➔ <strong>Manage deployments (จัดการการทำให้ใช้งานได้)</strong><br>
                    2. กดรูป <strong>ดินสอ ✏️</strong> ➔ ในช่อง <strong>Version</strong> ให้เลือก <strong>"New version" (เวอร์ชันใหม่)</strong><br>
                    3. ในช่อง <strong>Who has access (ผู้มีสิทธิ์เข้าถึง)</strong> ให้เลือกเป็น <strong>"Anyone" (ทุกคน)</strong><br>
                    4. กด <strong>Deploy</strong> แล้วคัดลอก URL ใหม่มาวางในระบบ POS อีกครั้ง
                </div>
            `;
            if (nameEl) nameEl.textContent = "เชื่อมต่อไม่สำเร็จ (โปรดตรวจสอบการตั้งค่า Deploy)";
            if (tabInvoices) tabInvoices.innerHTML = '<span class="badge badge-secondary" style="font-size: 0.72rem;">ยังไม่พร้อม</span>';
            if (tabSettlement) tabSettlement.innerHTML = '<span class="badge badge-secondary" style="font-size: 0.72rem;">ยังไม่พร้อม</span>';
            if (tabOrders) tabOrders.innerHTML = '<span class="badge badge-secondary" style="font-size: 0.72rem;">ยังไม่พร้อม</span>';
            if (tabBackup) tabBackup.innerHTML = '<span class="badge badge-secondary" style="font-size: 0.72rem;">ยังไม่พร้อม</span>';
        }

        if (window.lucide) window.lucide.createIcons();
    }

    /**
     * Restore all POS data from Google Sheets / Drive
     */
    async loadAllData() {
        return await this.sendToGoogle("LOAD_ALL");
    }
}

window.posGoogleSync = new GooglePOSSync();
window.googleSync = window.posGoogleSync;
window.googlePOSSync = window.posGoogleSync;
window.GoogleSheetSyncService = GooglePOSSync;
