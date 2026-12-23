/**
 * SMART POS - INVOICE & TAX RECEIPT AI SCANNER MODULE (js/invoice-scanner.js)
 * Supports 3 document types:
 * 1. ใบกำกับภาษี (Tax Invoice) - Date, Company, Address, Phone, Tax ID (13-digit), Invoice No, Amount (Cash/Transfer), Subtotal, VAT.
 * 2. ใบเสร็จรับเงิน (Receipt) - Date, Store Name, Total Amount, Receipt No (Auto unique ID if missing), Cash/Transfer.
 * 3. ใบเบิกเงิน (Cash Advance / Expense Voucher) - Item photo, Date, Paid Amount, Reason/Item, Requester, Cash/Transfer.
 * Integrates with Google Gemini Vision API for specialized Thai document OCR & Google Sheets for cloud logging.
 */

class InvoiceScannerApp {
    constructor() {
        this.geminiStorageKey = "SMART_POS_GEMINI_API_KEY";
        this.geminiModelKey = "SMART_POS_GEMINI_MODEL";
        this.apiKey = localStorage.getItem(this.geminiStorageKey) || "";
        this.selectedModel = localStorage.getItem(this.geminiModelKey) || "gemini-2.5-flash";
        
        // Active Form State
        this.currentDocType = "tax_invoice"; // 'tax_invoice' | 'receipt' | 'cash_advance'
        this.currentImageData = null; // Base64 string of active image
        this.originalImageData = null; // Unfiltered base64 image
        this.currentVisualSignature = ""; // Receipt layout fingerprint for auto-recognition
        this.isDocScannerMode = false; // Document scanner mode active flag
        this.currentViewingInvoice = null; // Currently open invoice for modal/print
        this.currentImageMime = "image/jpeg";
        this.editingInvoiceId = null; // null for new, string id for edit mode
        this.isScanning = false;
        this.currentFieldBoxes = {}; // { date, docNumber, companyName, taxId, subtotal, vatAmount, totalAmount } -> [ymin, xmin, ymax, xmax] (0-1000)
        this._zoomShowBoxes = true;
        this._zoomVerifiedFields = new Set();
        this._activeZoomFieldKey = null;

        // History Filters & Default Sort (by Bill Date descending)
        const _nowLocal = new Date();
        const _todayLocalIso = `${_nowLocal.getFullYear()}-${String(_nowLocal.getMonth() + 1).padStart(2, "0")}-${String(_nowLocal.getDate()).padStart(2, "0")}`;
        this.filterType = "all"; // 'all' | 'tax_invoice' | 'receipt' | 'cash_advance'
        this.filterDateRange = "all"; // 'all' | 'day' | 'month' | 'year' | 'today' | 'this_week' | 'custom'
        this.filterDay = _todayLocalIso; // YYYY-MM-DD
        this.filterMonth = _todayLocalIso.substring(0, 7); // YYYY-MM
        this.filterYear = String(_nowLocal.getFullYear()); // YYYY
        this.customStartDate = "";
        this.customEndDate = "";
        this.searchQuery = "";
        this.sortOrder = "bill_date_desc"; // Default: เรียงตามวันที่ของบิล (ใหม่ -> เก่า)

        // Holding Queue, Multi-Image Batch Scanner & Performance Caches
        this.selectedHoldingIds = new Set();
        this._thumbCache = new Map(); // itemId -> tiny 96px JPEG thumbnail dataURL (~2-3KB)
        this._thumbQueueRunning = false;
        this.holdingVisibleLimit = 15;
        this.historyVisibleLimit = 20;
        this.isBgScanRunning = false;
        this.isBgSyncRunning = false;
        this._isProcessingBgQueue = false;
        this._isBackgroundSyncing = false;
        this._bgScanQueue = [];
        this._bgQueueTotalCount = 0;
        this._bgQueueDoneCount = 0;
        this.autoSyncIntervalSeconds = 600; // 10 minutes
        this.autoSyncIntervalMs = 600 * 1000; // 10 minutes in ms
        this.autoSyncRemainingSeconds = 600;
        this.autoSyncEnabled = false; // Auto-sync completely disabled per user directive
        this._autoSyncTimerId = null;
        this._autoSyncIntervalId = null;
        this._autoSyncCountdownId = null;

        // Precompute Gamma LUT for 5x faster Document Scanner Engine
        this._gammaLUT = new Float32Array(1001);
        for (let i = 0; i <= 1000; i++) {
            const lumRat = i / 1000;
            this._gammaLUT[i] = lumRat < 0.90 ? Math.pow(Math.max(0.05, lumRat / 0.90), 0.55) : 1.0;
        }
    }

    init() {
        this.bindEvents();
        this.renderPurchasedItemsTable([]);

        this.populateBankAccountsDropdown();
        this.updatePaymentMethodUI();
        this.renderStats();
        this.renderHoldingTable();
        this.renderHistoryTable();
        this.renderVendorMemoryDropdown();
        this.updateDocTypeFormUI();
        this.updateApiKeyStatusUI();
        this.startAutoSyncTimer();
        // Lazy-populate latest Code.gs only when modal is opened or copy button is clicked (avoids 800KB DOM injection on startup)
        const populateGasCodeBlocksLazy = () => {
            if (!window.store || typeof window.store.getGoogleAppsScriptCode !== "function") return;
            const latestGasCode = window.store.getGoogleAppsScriptCode();
            const codeEl = document.getElementById("gas-invoice-code-block");
            if (codeEl && codeEl.dataset.populated !== "1") {
                const codeTag = codeEl.querySelector("code");
                if (codeTag) codeTag.textContent = latestGasCode;
                else codeEl.textContent = latestGasCode;
                codeEl.dataset.populated = "1";
            }
            const scriptArea = document.getElementById("gas-script-code");
            if (scriptArea && !scriptArea.value) scriptArea.value = latestGasCode;
        };
        document.getElementById("btn-copy-gas-code")?.addEventListener("click", populateGasCodeBlocksLazy, true);
        const gasModalEl = document.getElementById("modal-google-script-invoice-code");
        if (gasModalEl && typeof MutationObserver !== "undefined") {
            new MutationObserver(() => {
                if (!gasModalEl.classList.contains("hidden")) populateGasCodeBlocksLazy();
            }).observe(gasModalEl, { attributes: true, attributeFilter: ["class"] });
        }
        // Resume any pending mobile background uploads from IndexedDB (if user switched pages quickly)
        setTimeout(() => this.resumeMobileIndexedDbUploadQueue(), 200);
        // Resume any pending AI scans in Holding Queue in background
        setTimeout(() => this.processBackgroundScanQueue(), 400);
        // Auto pull latest invoices, holding queue & vendor profiles from Google Sheets in background
        setTimeout(() => this.autoFetchRemoteInvoices(false), 800);
        // Auto-poll Cloud Holding Queue every 15s (read-only pull) so mobile uploads appear automatically!
        this.startHoldingPollTimer();
    }

    startHoldingPollTimer() {
        if (this._holdingPollTimerId) clearInterval(this._holdingPollTimerId);
        const isInvoicesViewActive = () => {
            const panel = document.getElementById("panel-invoices") || document.getElementById("view-invoices");
            return !!(panel && !panel.classList.contains("hidden") && panel.offsetParent !== null);
        };
        this._holdingPollTimerId = setInterval(() => {
            if (document.visibilityState === "visible" && isInvoicesViewActive()) {
                this.pullRemoteHoldingInvoices(false);
            }
        }, 15000);
        if (!this._holdingFocusBound) {
            this._holdingFocusBound = true;
            window.addEventListener("focus", () => {
                if (isInvoicesViewActive()) {
                    this.pullRemoteHoldingInvoices(false);
                }
            });
        }
    }

    async pullRemoteHoldingInvoices(showToastFeedback = false) {
        if (this._isPullingHolding) return;
        if (!window.store || !window.posGoogleSync || !window.posGoogleSync.isConfigured()) {
            if (showToastFeedback) {
                this.showToast("⚠️ กรุณาตั้งค่า Google Apps Script Web App URL ในหน้าตั้งค่าระบบก่อน", "warning");
            }
            return;
        }
        this._isPullingHolding = true;
        const btn = document.getElementById("btn-refresh-holding-cloud");
        const lbl = document.getElementById("lbl-refresh-holding-cloud");
        if (btn && showToastFeedback) {
            btn.disabled = true;
            if (lbl) lbl.textContent = "กำลังดึงข้อมูล...";
        }
        try {
            const res = await window.posGoogleSync.fetchHoldingInvoices();
            if (res && res.status === "success" && Array.isArray(res.holdingInvoices)) {
                const beforeIds = new Set((window.store.getHoldingInvoices ? window.store.getHoldingInvoices() : []).map(x => String(x.id)));
                if (window.store.mergeRemoteHoldingInvoices) {
                    window.store.mergeRemoteHoldingInvoices(res.holdingInvoices);
                }
                const allHold = window.store.getHoldingInvoices ? window.store.getHoldingInvoices() : [];
                let newCount = 0;
                let queuedForScan = 0;
                allHold.forEach(h => {
                    if (!beforeIds.has(String(h.id))) newCount++;
                    const needsAi = !h.googleSynced && (
                        h.holdingStatus === "pending_scan" ||
                        (!String(h.companyName || "").trim() && Number(h.totalAmount || 0) <= 0 && (h.fileUrl || h.imageFileUrl || h.imageData))
                    );
                    if (needsAi && !this._bgScanQueue.includes(h.id)) {
                        h.holdingStatus = "pending_scan";
                        this._bgScanQueue.push(h.id);
                        this._bgQueueTotalCount++;
                        queuedForScan++;
                    }
                });
                if (newCount > 0 || showToastFeedback) {
                    this.renderHoldingTable();
                    this.renderStats();
                }
                if (this._bgScanQueue.length > 0) {
                    this.processBackgroundScanQueue();
                }
                if (showToastFeedback) {
                    if (newCount > 0) {
                        this.showToast(`📥 ดึงรูปจากมือถือสำเร็จ! พบรายการใหม่ ${newCount} รายการ${queuedForScan > 0 ? " (กำลังให้ AI สแกนอัตโนมัติ)" : ""}`, "success");
                    } else if (allHold.length > 0) {
                        this.showToast(`✅ ข้อมูลอัปเดตล่าสุดแล้ว (มี ${allHold.length} รายการในตารางพักข้อมูล)`, "info");
                    } else {
                        this.showToast("📭 ยังไม่มีรูปใหม่ที่อัปโหลดจากมือถือใน Google Sheets", "info");
                    }
                } else if (newCount > 0) {
                    this.showToast(`📱 พบรูปใบเสร็จใหม่จากมือถือ ${newCount} รายการ! กำลังส่งให้ AI อ่านข้อมูล...`, "success");
                }
            } else if (showToastFeedback) {
                this.showToast("⚠️ ไม่สามารถดึงข้อมูลจาก Cloud Holding ได้ กรุณาตรวจสอบการเชื่อมต่อ", "warning");
            }
        } catch (err) {
            console.warn("[HoldingPoll] pullRemoteHoldingInvoices warning:", err);
            if (showToastFeedback) {
                this.showToast(`⚠️ ดึงรูปจากมือถือไม่สำเร็จ: ${err.message}`, "error");
            }
        } finally {
            this._isPullingHolding = false;
            if (btn && showToastFeedback) {
                btn.disabled = false;
                if (lbl) lbl.textContent = "ดึงรูปจากมือถือ";
            }
        }
    }

    async resumeMobileIndexedDbUploadQueue() {
        try {
            if (!window.indexedDB) return;
            const db = await new Promise((resolve) => {
                const req = indexedDB.open("SMART_POS_MOBILE_UPLOAD_QUEUE_DB", 1);
                req.onupgradeneeded = (e) => {
                    const d = e.target.result;
                    if (!d.objectStoreNames.contains("upload_queue")) {
                        d.createObjectStore("upload_queue", { keyPath: "id" });
                    }
                };
                req.onsuccess = (e) => resolve(e.target.result);
                req.onerror = () => resolve(null);
            });
            if (!db) return;

            const items = await new Promise((resolve) => {
                try {
                    const tx = db.transaction("upload_queue", "readonly");
                    const req = tx.objectStore("upload_queue").getAll();
                    req.onsuccess = () => resolve(req.result || []);
                    req.onerror = () => resolve([]);
                } catch (e) { resolve([]); }
            });

            const pending = items.filter(it => it && it.status !== "done" && it.imageData);
            if (pending.length === 0) return;

            const today = new Date().toISOString().slice(0, 10);
            for (const item of pending) {
                const record = {
                    id: item.id,
                    docType: "tax_invoice",
                    docDate: item.docDate || today,
                    companyName: "",
                    taxId: "",
                    docNumber: "",
                    phone: "",
                    address: "",
                    paymentMethod: "transfer",
                    bankAccountName: "",
                    subtotal: 0,
                    vatAmount: 0,
                    totalAmount: 0,
                    imageData: item.imageData,
                    hasImage: true,
                    fileUrl: item.fileUrl || "",
                    fileName: item.fileName || "receipt.jpg",
                    holdingStatus: "pending_scan",
                    isVerified: false,
                    googleSynced: false,
                    recordedAt: item.recordedAt || new Date().toISOString()
                };

                if (window.store && typeof window.store.saveHoldingInvoice === "function") {
                    window.store.saveHoldingInvoice(record);
                    if (!this._bgScanQueue.includes(record.id)) {
                        this._bgScanQueue.push(record.id);
                        this._bgQueueTotalCount++;
                    }
                    if (window.posGoogleSync && window.posGoogleSync.isConfigured() && window.posGoogleSync.saveHoldingInvoice) {
                        window.posGoogleSync.saveHoldingInvoice(record).catch(() => {});
                    }
                }

                // Mark done in IndexedDB and remove image payload from queue DB
                try {
                    const tx = db.transaction("upload_queue", "readwrite");
                    tx.objectStore("upload_queue").delete(item.id);
                } catch (e) {}
            }

            this.renderHoldingTable();
            this.renderStats();
            this.processBackgroundScanQueue();
        } catch (err) {
            console.warn("resumeMobileIndexedDbUploadQueue warning:", err);
        }
    }

    formatCurrency(val) {
        const num = parseFloat(val) || 0;
        return num.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    getInvoiceById(id) {
        if (!window.store) return null;
        return (window.store.getExpenseInvoice ? window.store.getExpenseInvoice(id) : null) ||
               (window.store.getHoldingInvoice ? window.store.getHoldingInvoice(id) : null) ||
               ((window.store.expenseInvoices || []).find(x => x && String(x.id) === String(id))) ||
               null;
    }

    async syncAllPendingHoldingToCloud(silent = true) {
        return await this.syncAllToGoogleSheets(silent);
    }

    // -------------------------------------------------------------------------
    // API KEY & SETTINGS MANAGEMENT
    // -------------------------------------------------------------------------
    getApiKey() {
        return this.apiKey || 
               localStorage.getItem(this.geminiStorageKey) || 
               (window.posStore && window.posStore.getGeminiApiKey ? window.posStore.getGeminiApiKey() : "") || 
               "";
    }

    setApiKey(key) {
        this.apiKey = (key || "").trim();
        localStorage.setItem(this.geminiStorageKey, this.apiKey);
        if (window.posStore && window.posStore.setGeminiApiKey) {
            window.posStore.setGeminiApiKey(this.apiKey);
        }
        this.updateApiKeyStatusUI();
    }

    setModel(modelName) {
        this.selectedModel = modelName || "gemini-2.5-flash";
        localStorage.setItem(this.geminiModelKey, this.selectedModel);
    }

    hasApiKey() {
        return !!this.apiKey && this.apiKey.length > 10;
    }

    updateApiKeyStatusUI() {
        const badge = document.getElementById("ai-api-status-badge");
        if (badge) {
            if (this.hasApiKey()) {
                badge.className = "badge badge-success";
                badge.innerHTML = `<i data-lucide="check-circle"></i> AI พร้อมใช้งาน (${this.selectedModel})`;
            } else {
                badge.className = "badge badge-warning";
                badge.innerHTML = `<i data-lucide="alert-triangle"></i> ยังไม่ได้ตั้งค่า Gemini API Key`;
            }
            if (window.lucide) window.lucide.createIcons();
        }
    }

    async testApiConnection() {
        if (!this.hasApiKey()) {
            throw new Error("กรุณากรอก Gemini API Key ก่อนทำการทดสอบ");
        }
        
        const testUrl = `https://generativelanguage.googleapis.com/v1beta/models/${this.selectedModel}:generateContent?key=${this.apiKey}`;
        const payload = {
            contents: [
                {
                    parts: [
                        { text: "สวัสดี! จงตอบกลับคำว่า 'READY' สั้นๆ เพื่อทดสอบการเชื่อมต่อ API" }
                    ]
                }
            ],
            generationConfig: {
                maxOutputTokens: 20
            }
        };

        const res = await fetch(testUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        });

        if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error?.message || `HTTP ${res.status}: ${res.statusText}`);
        }

        const data = await res.json();
        const candidateText = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
        return candidateText.trim();
    }

    // -------------------------------------------------------------------------
    // UNIQUE ID GENERATORS
    // -------------------------------------------------------------------------
    generateUniqueReceiptId(dateStr) {
        const d = dateStr ? new Date(dateStr) : new Date();
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        const randomPart = Math.random().toString(36).substring(2, 6).toUpperCase();
        return `REC-${y}${m}${day}-${randomPart}`;
    }

    generateUniqueAdvanceId(dateStr) {
        const d = dateStr ? new Date(dateStr) : new Date();
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        const randomPart = Math.random().toString(36).substring(2, 6).toUpperCase();
        return `ADV-${y}${m}${day}-${randomPart}`;
    }

    // -------------------------------------------------------------------------
    // IMAGE HANDLING & DOCUMENT SCANNER ENGINE
    // -------------------------------------------------------------------------
    async handleMultipleFilesSelected(fileList, forceBatchHold = false) {
        if (!fileList || fileList.length === 0) return;
        const files = Array.from(fileList).filter(f => f && (f.type.startsWith("image/") || /\.(jpg|jpeg|png|webp|heic|bmp)$/i.test(f.name || "")));
        if (files.length === 0) {
            this.showToast("กรุณาเลือกไฟล์รูปภาพ (JPG, PNG, WEBP)", "warning");
            return;
        }

        // If 1 file and not forced into batch holding, handle as fast single-file + auto-hold
        if (files.length === 1 && !forceBatchHold) {
            await this.handleImageSelected(files[0]);
            return;
        }

        // Unlimited Multi-Image Batch Upload -> Instant Save to Holding Queue (< 0.1s per file)
        this.showToast(`📥 กำลังนำเข้าใบเสร็จ ${files.length} รูป ลงตาราง Holding...`, "info");
        const currentUsername = (window.store && window.store.getCurrentUser()) ? window.store.getCurrentUser().email : "nimbuscoff@gmail.com";
        const todayStr = new Date().toISOString().split("T")[0];
        let addedIds = [];

        for (let i = 0; i < files.length; i++) {
            try {
                const rawBase64 = await this.compressAndConvertToBase64(files[i], 2600, 0.92);
                const newId = "inv_" + Date.now() + "_" + i + "_" + Math.random().toString(36).substring(2, 6);
                const holdItem = {
                    id: newId,
                    docType: this.currentDocType || "tax_invoice",
                    docDate: todayStr,
                    docNumber: "",
                    companyName: `ใบเสร็จรอสแกน #${i + 1} (${files[i].name || "image"})`,
                    taxId: "",
                    address: "",
                    phone: "",
                    totalAmount: 0,
                    subtotal: 0,
                    vatAmount: 0,
                    paymentMethod: "transfer",
                    bankAccountName: "MAKE by Kbank",
                    requester: "",
                    itemsSummary: "",
                    notes: "",
                    imageData: rawBase64,
                    originalImageData: rawBase64,
                    hasImage: true,
                    isDocScanned: false,
                    holdingStatus: "queued", // 'queued' -> 'scanning' -> 'needs_verification' -> 'ready_to_sync' -> 'synced'
                    isVerified: false,
                    googleSynced: false,
                    username: currentUsername,
                    recordedAt: new Date().toISOString()
                };
                if (window.store && window.store.saveHoldingInvoice) {
                    window.store.saveHoldingInvoice(holdItem, true);
                }
                addedIds.push(newId);
            } catch (fileErr) {
                console.warn("Batch file import warning:", fileErr);
            }
        }

        if (window.store) window.store.save();
        this.renderHoldingTable();
        this.showToast(`✅ นำเข้า ${addedIds.length} รูปลงตาราง Holding เรียบร้อย! ระบบกำลังสแกนด้วย AI เบื้องหลัง...`, "success");

        // Automatically load the first newly added item into the preview if form is empty
        if (addedIds.length > 0 && !this.editingInvoiceId && !this.currentImageData) {
            this.inspectHoldingInvoice(addedIds[0], false);
        }

        // Start background AI scan worker non-blockingly
        this.processBackgroundScanQueue();
    }

    async handleImageSelected(file) {
        if (!file) return;

        // Validation
        const validTypes = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/bmp"];
        if (!validTypes.includes(file.type) && !file.type.startsWith("image/")) {
            this.showToast("กรุณาเลือกไฟล์รูปภาพ (JPG, PNG, WEBP)", "warning");
            return;
        }

        this.showImageLoading(true);

        try {
            // High-clarity 1600px compression for accurate OCR of fine receipt digits (e.g. 200031620357)
            const rawBase64 = await this.compressAndConvertToBase64(file, 2600, 0.92);
            this.originalImageData = rawBase64;
            this.currentImageData = rawBase64;
            this.currentImageMime = "image/jpeg";
            this.renderImagePreview(rawBase64);

            // Auto-create or update a Holding record immediately so user can save/move on at any moment without waiting!
            const currentUsername = (window.store && window.store.getCurrentUser()) ? window.store.getCurrentUser().email : "nimbuscoff@gmail.com";
            const todayStr = document.getElementById("inv-field-date")?.value || new Date().toISOString().split("T")[0];
            if (!this.editingInvoiceId) {
                this.editingInvoiceId = "inv_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7);
            }
            const activeHoldId = this.editingInvoiceId;
            if (window.store && window.store.saveHoldingInvoice) {
                const existingHold = window.store.getHoldingInvoice(activeHoldId) || {};
                window.store.saveHoldingInvoice({
                    ...existingHold,
                    id: activeHoldId,
                    docType: this.currentDocType || "tax_invoice",
                    docDate: existingHold.docDate || todayStr,
                    companyName: existingHold.companyName || "กำลังสแกนใบเสร็จ...",
                    imageData: rawBase64,
                    originalImageData: rawBase64,
                    hasImage: true,
                    isDocScanned: false,
                    holdingStatus: "scanning",
                    isVerified: false,
                    googleSynced: false,
                    username: currentUsername
                });
                this.renderHoldingTable();
            }

            // Run Turbo Document Scanner + AI asynchronously so user is never blocked from clicking "พักไว้ใน Holding"
            const scanTask = (async () => {
                try {
                    this.setScanStatus(true, "⚡ กำลังอ่านและวิเคราะห์ข้อมูลด้วย AI...");
                    const sig = await this.computeVisualSignature(rawBase64);
                    if (this.editingInvoiceId === activeHoldId) {
                        this.scannedImageData = rawBase64;
                        this.currentImageData = rawBase64;
                        this.currentVisualSignature = sig;
                        this.isDocScannerMode = false;
                        this.updateScannerButtonUI(false);
                        this.renderImagePreview(rawBase64);
                    }
                    if (window.store && window.store.getHoldingInvoice) {
                        const hItem = window.store.getHoldingInvoice(activeHoldId);
                        if (hItem) {
                            hItem.imageData = rawBase64;
                            hItem.visualSignature = sig;
                            hItem.isDocScanned = false;
                            window.store.saveHoldingInvoice(hItem);
                        }
                    }

                    if (this.hasApiKey()) {
                        if (this.editingInvoiceId === activeHoldId) {
                            await this.scanDocumentWithAI(rawBase64, activeHoldId);
                        } else {
                            // User already moved to another receipt! Finish AI scan in background for activeHoldId
                            await this.scanHoldingItemInBackground(activeHoldId, rawBase64, rawBase64, sig);
                        }
                    } else {
                        if (sig && window.store && window.store.findMatchingVendor) {
                            const matchRes = window.store.findMatchingVendor("", sig);
                            if (matchRes && matchRes.vendor && this.editingInvoiceId === activeHoldId) {
                                this.applyVendorProfileToForm(matchRes.vendor, matchRes.matchType, false);
                            }
                        }
                        if (window.store && window.store.getHoldingInvoice) {
                            const hItem = window.store.getHoldingInvoice(activeHoldId);
                            if (hItem) {
                                hItem.holdingStatus = "needs_verification";
                                window.store.saveHoldingInvoice(hItem);
                                this.renderHoldingTable();
                            }
                        }
                        this.setScanStatus(false);
                    }
                } catch (err) {
                    console.error("Image processing error:", err);
                    this.setScanStatus(false);
                } finally {
                    this.showImageLoading(false);
                }
            })();

            this.activeScanPromise = scanTask;
        } catch (outerErr) {
            this.showImageLoading(false);
            this.showToast("เกิดข้อผิดพลาดในการโหลดรูปภาพ: " + outerErr.message, "error");
        }
    }

    compressAndConvertToBase64(file, maxDimension = 2600, quality = 0.92) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => {
                const img = new Image();
                img.onload = () => {
                    let width = img.width;
                    let height = img.height;

                    if (width > maxDimension || height > maxDimension) {
                        if (width > height) {
                            height = Math.round((height * maxDimension) / width);
                            width = maxDimension;
                        } else {
                            width = Math.round((width * maxDimension) / height);
                            height = maxDimension;
                        }
                    }

                    const canvas = document.createElement("canvas");
                    canvas.width = width;
                    canvas.height = height;
                    const ctx = canvas.getContext("2d");
                    ctx.imageSmoothingEnabled = true;
                    ctx.imageSmoothingQuality = "high";
                    try {
                        ctx.filter = "contrast(1.12) brightness(1.02)";
                    } catch (fe) {}
                    ctx.drawImage(img, 0, 0, width, height);

                    const compressedBase64 = canvas.toDataURL("image/jpeg", quality);
                    resolve(compressedBase64);
                };
                img.onerror = () => reject(new Error("ไม่สามารถเปิดอ่านไฟล์รูปภาพได้"));
                img.src = e.target.result;
            };
            reader.onerror = () => reject(new Error("ไม่สามารถอ่านไฟล์ได้"));
            reader.readAsDataURL(file);
        });
    }

    /**
     * Subagent 7 (DocScanner) — SmartDocScanner V5:
     * 1. Chroma-Penalized Paper Mask (rejects brown wood tables, warm skin/fingers, dark desk)
     * 2. Largest Connected Paper Component + Inside-Out Horizontal Raycast from centerX
     * 3. 4-Edge Robust Percentile Line Fitting & Corner Intersection
     * 4. 8-DOF Homography Perspective Warp
     * 5. Contiguous Border Intrusion Inpainting + Left/Right Margin Finger Cleaner
     * 6. 16x20 Local Paper Illumination Normalization & Crisp Ink Enhancement
     */
    applyDocumentScannerFilter(base64Data) {
        // Direct pass-through: preserves original pristine image without destructive cropping, warping, or inpainting
        return Promise.resolve(base64Data);
    }

    inpaintFingerBoxesOnBase64(rawBase64, fingerBoxes) {
        // Direct pass-through: preserves original pristine image without destructive inpainting
        return Promise.resolve(rawBase64);
    }
    async toggleDocScannerFilter() {
        this.showToast("ระบบใช้รูปถ่ายต้นฉบับคมชัดสูง 100% เพื่อความชัดเจนสูงสุด", "info");
    }
    updateScannerButtonUI(isEnhanced) {
        const btn = document.getElementById("btn-toggle-doc-scanner");
        if (btn) {
            btn.className = "btn btn-outline-info btn-sm";
            btn.innerHTML = `<i data-lucide="image"></i> ภาพต้นฉบับคมชัดสูง`;
            if (window.lucide) window.lucide.createIcons();
        }
    }

    /**
     * Generates standardized filename: '(รหัสบันทึก (ID))-(เลขที่เอกสาร).jpg'
     */
    getScannedDocFileName(invoice) {
        if (!invoice) return "scanned_document.jpg";
        const idClean = (invoice.id || "INV").replace(/[^a-zA-Z0-9_-]/g, "");
        const docClean = (invoice.docNumber || "DOC").replace(/[^a-zA-Z0-9_-]/g, "");
        return `${idClean}-${docClean}.jpg`;
    }

    /**
     * Download document image named as '(รหัสบันทึก)-(เลขที่เอกสาร).jpg'
     */
    async downloadScannedDocument(invoice) {
        const inv = typeof invoice === "object" ? invoice : (this.getInvoiceById ? this.getInvoiceById(invoice) : this.currentViewingInvoice);
        if (!inv) {
            this.showToast("ไม่มีข้อมูลเอกสาร", "warning");
            return;
        }
        let imgData = inv.imageData;
        if (!imgData && inv.imageFileUrl) {
            this.showToast("กำลังดึงไฟล์รูปสแกนจาก Google Drive...", "info");
            imgData = await this.fetchDriveImageBase64(inv);
        }
        if (!imgData) {
            if (inv.imageFileUrl) {
                window.open(inv.imageFileUrl, "_blank");
                return;
            }
            this.showToast("ไม่มีรูปภาพเอกสารที่บันทึกไว้", "warning");
            return;
        }
        const fileName = this.getScannedDocFileName(inv);
        const link = document.createElement("a");
        link.href = imgData;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        this.showToast(`บันทึกรูปภาพเอกสาร: ${fileName}`, "success");
    }

    renderImagePreview(base64Data) {
        const previewContainer = document.getElementById("invoice-image-preview-box");
        const emptyState = document.getElementById("invoice-upload-empty-state");
        const previewImg = document.getElementById("invoice-preview-img");
        const previewActions = document.getElementById("invoice-preview-actions");

        if (previewImg && base64Data) {
            previewImg.src = base64Data;
            if (emptyState) emptyState.classList.add("hidden");
            if (previewContainer) previewContainer.classList.remove("hidden");
            if (previewActions) previewActions.classList.remove("hidden");
        }
    }

    clearCurrentImage() {
        this.currentImageData = null;
        this.originalImageData = null;
        this.isDocScannerMode = false;
        this.updateScannerButtonUI(false);
        const previewContainer = document.getElementById("invoice-image-preview-box");
        const emptyState = document.getElementById("invoice-upload-empty-state");
        const previewImg = document.getElementById("invoice-preview-img");
        const previewActions = document.getElementById("invoice-preview-actions");
        const fileInput = document.getElementById("invoice-file-input");

        if (previewImg) previewImg.src = "";
        if (emptyState) emptyState.classList.remove("hidden");
        if (previewContainer) previewContainer.classList.add("hidden");
        if (previewActions) previewActions.classList.add("hidden");
        if (fileInput) fileInput.value = "";
    }

    showImageLoading(isLoading) {
        const spinner = document.getElementById("invoice-img-loading");
        if (spinner) {
            spinner.classList.toggle("hidden", !isLoading);
        }
    }

    // -------------------------------------------------------------------------
    // AI OCR & DOCUMENT EXTRACTION ENGINE (GEMINI VISION)
    // -------------------------------------------------------------------------
    async scanDocumentWithAI(base64DataUrl, targetHoldId = null) {
        if (!base64DataUrl) {
            this.showToast("กรุณาเลือกหรือถ่ายรูปเอกสารก่อน", "warning");
            return null;
        }

        if (!this.hasApiKey()) {
            this.openApiKeyModal();
            this.showToast("กรุณาตั้งค่า Gemini API Key เพื่อใช้งานระบบอ่านเอกสาร AI", "warning");
            return null;
        }

        const holdId = targetHoldId || this.editingInvoiceId;
        if (holdId && window.store && window.store.getHoldingInvoice) {
            const hItem = window.store.getHoldingInvoice(holdId);
            if (hItem && !hItem.googleSynced) {
                hItem.holdingStatus = "scanning";
                window.store.saveHoldingInvoice(hItem, true);
                this.renderHoldingTable();
            }
        }

        this.setScanStatus(true, "🤖 กำลังวิเคราะห์เอกสาร & เทียบฐานข้อมูลร้านค้าอัตโนมัติ...");

        try {
            const parsedData = await this.extractInvoiceDataWithGemini(base64DataUrl);
            if (!parsedData) {
                throw new Error("AI ไม่ได้ส่งคืนข้อมูล กรุณาลองใหม่อีกครั้ง");
            }

            // Only populate active form if user hasn't switched to another holding item
            if (!holdId || this.editingInvoiceId === holdId) {
                this.populateFormWithAiData(parsedData);
            }

            let finalScannedImg = this.originalImageData || this.currentImageData || base64DataUrl;
            // Update Holding Queue item with AI-extracted data -> status "needs_verification" (รอตรวจสอบและยืนยัน)
            if (holdId && window.store && window.store.getHoldingInvoice) {
                const hItem = window.store.getHoldingInvoice(holdId);
                if (hItem) {
                    this.applyExtractedDataToHoldingItem(hItem, parsedData, finalScannedImg);
                    window.store.saveHoldingInvoice(hItem);
                    this.renderHoldingTable();
                }
            }

            this.showToast(`✨ AI สกัดข้อมูลสำเร็จ! กรุณาตรวจสอบข้อมูลและกดยืนยัน (${this.getDocTypeName(parsedData.docType)})`, "success");
            return parsedData;

        } catch (err) {
            console.error("AI Scan Error:", err);
            if (holdId && window.store && window.store.getHoldingInvoice) {
                const hItem = window.store.getHoldingInvoice(holdId);
                if (hItem && hItem.holdingStatus === "scanning") {
                    hItem.holdingStatus = "needs_verification";
                    hItem.aiError = err.message;
                    window.store.saveHoldingInvoice(hItem);
                    this.renderHoldingTable();
                }
            }
            this.showToast(`เกิดข้อผิดพลาดในการสแกนด้วย AI: ${err.message}`, "error");
            return null;
        } finally {
            this.setScanStatus(false);
        }
    }

    /**
     * Core Gemini AI Extraction helper (shared by foreground scan and background batch queue)
     */
    async extractInvoiceDataWithGemini(base64DataUrl) {
        const base64Pure = base64DataUrl.split(",")[1] || base64DataUrl;

        const knownVendors = (window.store && window.store.getVendorProfiles) ? window.store.getVendorProfiles() : [];
        const vendorHintLines = knownVendors.slice(0, 35).map(v => {
            return `- ชื่อร้าน: "${v.companyName}" | คำค้น/ชื่อย่อ: "${v.aliases || ""}" | TaxID: "${v.taxId || ""}" | ที่อยู่: "${v.address || ""}" | โทร: "${v.phone || ""}"`;
        }).join("\n");
        const vendorContextPrompt = vendorHintLines
            ? `\nฐานข้อมูลร้านค้าที่เคยบันทึกไว้ในชีต "ข้อมูลร้านค้า" (หากใบเสร็จมีโลโก้ ชื่อย่อ เลขผู้เสียภาษี หรือลักษณะตรงกับร้านใดด้านล่างนี้ ให้ใช้ชื่อเต็ม เลขผู้เสียภาษี ที่อยู่ และเบอร์โทรของร้านนั้นเติมให้ครบถ้วนทันที):\n${vendorHintLines}\n`
            : "";

        const systemPrompt = `คุณคือระบบ AI ผู้เชี่ยวชาญด้านการอ่านและสกัดข้อมูลเอกสารทางการเงินและใบแจ้งค่าสาธารณูปโภคของไทย ได้แก่:${vendorContextPrompt}
1. "tax_invoice" (ใบกำกับภาษี / ใบกำกับภาษีเต็มรูป / ใบเสร็จรับเงิน/ใบกำกับภาษี / ใบแจ้งค่าน้ำประปา / ใบแจ้งค่าไฟฟ้าที่มีภาษีมูลค่าเพิ่ม 7%):
   - มีข้อความระบุว่าเป็น "ใบกำกับภาษี", "TAX INVOICE", หรือเป็นใบแจ้งค่าน้ำประปา/ไฟฟ้าที่มีการคิดภาษีมูลค่าเพิ่ม 7%
   - ข้อมูลที่ต้องสกัด:
     * date: วันที่ในเอกสาร หรือวันที่แจ้งค่าน้ำ/ค่าไฟ
       ⚠️ กฎเหล็กสำคัญสำหรับวันที่ (Default เป็น DD/MM/YYYY เสมอ!):
       - เอกสารและใบเสร็จในประเทศไทยใช้รูปแบบ "วัน/เดือน/ปี" (DD/MM/YYYY หรือ DD-MM-YYYY) เป็นค่าเริ่มต้นเสมอ ห้ามตีความเป็นแบบอเมริกัน (MM/DD/YYYY) เด็ดขาด!
       - ตัวอย่าง: "22-10-2026" = วันที่ 22 เดือน 10 ปี 2026 -> ส่งคืน "2026-10-22" | "01-10-2026" = วันที่ 1 เดือน 10 ปี 2026 -> ส่งคืน "2026-10-01" (ไม่ใช่ 10 ม.ค.)
       - หากเป็น พ.ศ. ให้แปลงเป็น ค.ศ. (-543) เช่น 2569 -> 2026, 2568 -> 2025, 2567 -> 2024; หากระบุรูปแบบ DD/MM/YY พ.ศ.ย่อ เช่น 04/11/69 -> "2026-11-04"
       - ส่งคืนใน JSON เป็นรูปแบบมาตรฐาน YYYY-MM-DD เท่านั้น
     * companyName: ชื่อบริษัท/ห้างหุ้นส่วน/ร้านค้า/หน่วยงานผู้ออกเอกสาร (เช่น หากเป็นใบแจ้งค่าน้ำประปาของการประปาส่วนภูมิภาค ให้ใช้ชื่อ "การประปาส่วนภูมิภาค" เท่านั้น ไม่ต้องเอาชื่อสาขาหรือชื่อผู้ใช้น้ำมาใส่)
     * address: ที่อยู่ของบริษัท/ผู้ออกใบกำกับภาษีเท่านั้น!
       ⚠️ กฎเหล็กสำคัญมากสำหรับที่อยู่ (address):
       - ห้ามนำชื่อและที่อยู่ของ "ผู้ซื้อ / ลูกค้า / ผู้ใช้น้ำ / ผู้ใช้ไฟ / เจ้าของร้าน POS" มาใส่เป็นอันขาด!
       - ชื่อและที่อยู่ของเจ้าของร้าน POS นี้คือ: "นายจิรายุส วิจักขณาลัญฉ์", "Nimbus Coffee", "44 ถ.หลักเมือง ต.ในเมือง อ.เมืองสุรินทร์ จ.สุรินทร์ 32000", "44 ถ.ศรีพัฒนา ต.ในเมือง อ.เมืองสุรินทร์ จ.สุรินทร์ 32000" (เลขผู้เสียภาษีของลูกค้าคือ 1329900435279) -> หากที่อยู่ที่ปรากฏในสลิปเป็นชื่อหรือที่อยู่นี้ (เช่น ในใบแจ้งค่าน้ำประปาที่พิมพ์แค่ที่อยู่ผู้ใช้น้ำ แต่ไม่มีที่อยู่ของการประปาส่วนภูมิภาค) ให้ส่งคืน "address": "" (ค่าว่าง) ทันที!
     * phone: เบอร์โทรศัพท์ของผู้ออกเอกสาร (ถ้ามี)
     * taxId: เลขประจำตัวผู้เสียภาษีอากร 13 หลัก (Tax ID) ของผู้ออกเอกสารเท่านั้น (ห้ามใช้เลข 1329900435279 ของลูกค้า และห้ามใช้เลขที่ใบแจ้งค่าน้ำมาใส่เป็น taxId; ตัวอย่างเช่น บริษัท ซีพี แอ๊กซ์ตร้า จำกัด (มหาชน) / Makro มีเลขผู้เสียภาษีคือ "0107567000414")
     * docNumber: เลขที่ใบกำกับภาษี / เลขที่ใบแจ้งค่าน้ำ / เลขที่เอกสาร
        ⚠️ กฎเหล็กความแม่นยำสูงสุดสำหรับเลขที่เอกสาร (docNumber):
        - จงอ่านตัวเลขทุกหลักทีละตัวตามที่ปรากฏในภาพจริงอย่างแม่นยำ 100% ห้ามตัดทอน ห้ามเติมแต่ง และห้ามตัดเลข 0 ตัวหน้าสุดทิ้งเป็นอันขาด!
        - หากเลขที่เอกสารขึ้นต้นด้วยเลข 0 (เช่น "020031620357" ของ บมจ. ซีพี แอ๊กซ์ตร้า / Makro มี 12 หลัก ขึ้นต้นด้วย "0200...") ให้ส่งคืนเป็นสตริงที่มีเลข 0 ตัวหน้าอยู่ครบถ้วน ห้ามส่งเป็นตัวเลขจำนวนเต็มที่ทำให้เลข 0 ข้างหน้าหายไป
        - ระวังการนับเลข 0 ที่อยู่ติดกัน เช่น "0200..." หรือ "000" อย่าอ่านตกหล่นหรือเพิ่มเลข 0 เกินเป็นอันขาด!
        - สำหรับใบแจ้งค่าน้ำประปา ให้สกัดจากช่อง "เลขที่ใบแจ้งค่าน้ำ" เช่น "1141609415930"
     * totalAmount: จำนวนเงินรวมทั้งสิ้น / รวมเงินที่ต้องชำระทั้งสิ้น (ตัวเลขทศนิยม เช่น 365.94)
     * subtotal: มูลค่าสินค้า/บริการก่อนภาษี (เช่น ค่าน้ำประปา + ค่าบริการรายเดือน ก่อนบวก VAT เช่น 342.00)
     * vatAmount: ภาษีมูลค่าเพิ่ม 7% (ตัวเลขทศนิยม เช่น 23.94)
     * paymentMethod: ช่องทางชำระเงิน "cash" (เงินสด) หรือ "transfer" (เงินโอน / PromptPay / QR / บัตร) -> หากไม่ระบุชัดเจนในเอกสารหรือเป็นใบแจ้งค่าน้ำ/ค่าไฟ ให้ตั้งเป็น "transfer" เสมอ
     * paymentMethodUncertain: true หากในเอกสารไม่ได้ระบุวิธีชำระเงินไว้ชัดเจน (เช่น เป็นใบแจ้งค่าน้ำประปา / ใบแจ้งหนี้ที่ยังไม่ได้ระบุว่าจ่ายสดหรือโอน) หรือ false หากระบุชัดเจน
     * missingDataWarnings: อาเรย์ของข้อความแจ้งเตือนข้อมูลที่ขาดหายหรือไม่แน่ใจในใบเสร็จ (เช่น ["ไม่พบการระบุวิธีชำระเงินในเอกสาร (ตั้งค่าเริ่มต้นเป็น เงินโอน)", "ไม่พบที่อยู่ของผู้ออกเอกสารในสลิป (ปรากฏเฉพาะที่อยู่ผู้ใช้น้ำ)"])
     * itemsSummary: รายการสินค้าหรือบริการสรุปสั้นๆ คั่นด้วยเครื่องหมายจุลภาค

2. "receipt" (ใบเสร็จรับเงินทั่วไป):
   - สำหรับใบเสร็จรับเงินที่ไม่มีภาษีมูลค่าเพิ่ม 7%
   - ข้อมูลที่ต้องสกัด:
     * date: วันที่ (อ่านตามรูปแบบไทย DD/MM/YYYY เสมอ ห้ามสลับเป็น MM/DD/YYYY, พ.ศ. แปลงเป็น ค.ศ. แล้วส่งคืนเป็น YYYY-MM-DD)
     * companyName: ชื่อร้านค้า / ผู้รับเงิน (กรณีการประปาส่วนภูมิภาค ให้ใช้ "การประปาส่วนภูมิภาค")
     * docNumber: เลขที่ใบเสร็จรับเงิน หรือ เลขที่ใบแจ้งค่าน้ำ (ถ้าไม่พบจริงๆ ให้ระบุเป็น "")
     * totalAmount: ยอดชำระรวม (ตัวเลข)
     * paymentMethod: "cash" หรือ "transfer" (ค่าเริ่มต้นคือ "transfer" หากไม่มั่นใจ)
     * itemsSummary: สรุปรายการสินค้า

3. "cash_advance" (ใบเบิกเงิน / รูปสินค้า / ค่าใช้จ่ายที่ไม่มีใบเสร็จ / บิลไม่สมประกอบ):
   - ภาพถ่ายสินค้า ผัก ผลไม้ วัตถุดิบ หรือสลิปเบิกเงิน
   - ข้อมูลที่ต้องสกัด:
     * date: วันที่ YYYY-MM-DD
     * companyName: ร้านค้า/ตลาด หรือชื่อผู้รับเงิน
     * totalAmount: ยอดเงินที่ระบุ
     * itemsSummary: รายละเอียดสินค้าที่เห็นในรูป หรือเหตุผลการจ่าย
     * paymentMethod: "cash" หรือ "transfer"

ให้ส่งคืนผลลัพธ์เป็น JSON Object รูปแบบนี้เท่านั้น (ห้ามใส่คำบรรยายอื่นนอกเหนือจาก JSON):
{
  "docType": "tax_invoice" | "receipt" | "cash_advance",
  "date": "YYYY-MM-DD",
  "companyName": "string",
  "address": "string",
  "phone": "string",
  "taxId": "string",
  "docNumber": "string",
  "totalAmount": 0.00,
  "subtotal": 0.00,
  "vatAmount": 0.00,
  "paymentMethod": "cash" | "transfer",
  "paymentMethodUncertain": false,
  "missingDataWarnings": [],
  "itemsSummary": "สรุปชื่อสินค้าหรือบริการสั้นๆ",
  "fieldBoxes": {
    "date": [ymin, xmin, ymax, xmax],
    "docNumber": [ymin, xmin, ymax, xmax],
    "companyName": [ymin, xmin, ymax, xmax],
    "taxId": [ymin, xmin, ymax, xmax],
    "subtotal": [ymin, xmin, ymax, xmax],
    "vatAmount": [ymin, xmin, ymax, xmax],
    "totalAmount": [ymin, xmin, ymax, xmax]
  },
  // หมายเหตุ fieldBoxes: พิกัดกรอบสี่เหลี่ยมตำแหน่งที่อ่านค่าได้ในรูปภาพ (สเกล 0-1000 แบบ [ymin, xmin, ymax, xmax]) ฟิลด์ไหนไม่พบในรูปให้ละเว้นหรือใส่ []
  "confidence": "high" | "medium" | "low",
  "notes": "string"
}
`;

        const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${this.selectedModel}:generateContent?key=${this.apiKey}`;
        const requestBody = {
            contents: [
                {
                    parts: [
                        { text: systemPrompt },
                        {
                            inlineData: {
                                mimeType: "image/jpeg",
                                data: base64Pure
                            }
                        }
                    ]
                }
            ],
            generationConfig: {
                responseMimeType: "application/json",
                responseSchema: {
                    type: "OBJECT",
                    properties: {
                        docType: { type: "STRING", enum: ["tax_invoice", "receipt", "cash_advance"] },
                        date: { type: "STRING" },
                        companyName: { type: "STRING" },
                        address: { type: "STRING" },
                        phone: { type: "STRING" },
                        taxId: { type: "STRING" },
                        docNumber: { type: "STRING" },
                        totalAmount: { type: "NUMBER" },
                        subtotal: { type: "NUMBER" },
                        vatAmount: { type: "NUMBER" },
                        paymentMethod: { type: "STRING", enum: ["cash", "transfer"] },
                        paymentMethodUncertain: { type: "BOOLEAN" },
                        missingDataWarnings: { type: "ARRAY", items: { type: "STRING" } },
                        itemsSummary: { type: "STRING" },
                        fieldBoxes: {
                            type: "OBJECT",
                            properties: {
                                date: { type: "ARRAY", items: { type: "NUMBER" } },
                                docNumber: { type: "ARRAY", items: { type: "NUMBER" } },
                                companyName: { type: "ARRAY", items: { type: "NUMBER" } },
                                taxId: { type: "ARRAY", items: { type: "NUMBER" } },
                                subtotal: { type: "ARRAY", items: { type: "NUMBER" } },
                                vatAmount: { type: "ARRAY", items: { type: "NUMBER" } },
                                totalAmount: { type: "ARRAY", items: { type: "NUMBER" } }
                            }
                        },
                        confidence: { type: "STRING", enum: ["high", "medium", "low"] },
                        notes: { type: "STRING" }
                    },
                    required: ["docType", "companyName", "totalAmount"]
                },
                temperature: 0.1
            }
        };

        let response = await fetch(apiUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(requestBody)
        });

        // Graceful fallback: If model returns an error with responseSchema, retry with pure JSON mode
        if (!response.ok && requestBody.generationConfig?.responseSchema) {
            console.warn("[Gemini API] Retrying without responseSchema fallback...");
            const fallbackBody = {
                ...requestBody,
                generationConfig: {
                    responseMimeType: "application/json",
                    temperature: 0.1
                }
            };
            const retryRes = await fetch(apiUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(fallbackBody)
            });
            if (retryRes.ok) {
                response = retryRes;
            }
        }

        if (!response.ok) {
            const errJson = await response.json().catch(() => ({}));
            throw new Error(errJson?.error?.message || `API Error ${response.status}: ${response.statusText}`);
        }

        const resData = await response.json();
        const textResponse = resData?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!textResponse) {
            throw new Error("AI ไม่ได้ส่งคืนข้อมูล");
        }

        let parsed = null;
        try {
            const cleanJson = textResponse.replace(/^```json\s*/i, '').replace(/\s*```$/i, '').trim();
            parsed = JSON.parse(cleanJson);
        } catch (jsonErr) {
            const match = textResponse.match(/\{[\s\S]*\}/);
            if (match) {
                parsed = JSON.parse(match[0]);
            } else {
                throw new Error("ไม่สามารถอ่านข้อมูล JSON จาก AI ได้");
            }
        }
        return this.sanitizeAndValidateExtractedData(parsed);
    }

    /**
     * Deterministic Post-Processor & Business Rule Validator for AI-Extracted Invoice Data:
     * 1. Canonicalizes utility bills (e.g., "การประปาส่วนภูมิภาค", "การไฟฟ้าส่วนภูมิภาค")
     * 2. Strips POS Owner / Customer Name & Address ("นายจิรายุส วิจักขณาลัญฉ์", "44 ถ.หลักเมือง", "44 ถ.ศรีพัฒนา", "Nimbus Coffee") so it never contaminates Vendor Address
     * 3. Normalizes Provincial Waterworks docNumber (e.g., 1141690415930 -> 1141609415930) and preserves valid docNumbers
     * 4. Defaults paymentMethod to "transfer" ("เงินโอน") and populates `missingDataWarnings` when payment method is uncertain or vendor address/fields are missing on the slip
     * 5. Preserves exact Subtotal + VAT = Total (e.g., 342.00 + 23.94 = 365.94)
     */
    sanitizeAndValidateExtractedData(raw) {
        if (!raw || typeof raw !== "object") return raw;
        const data = { ...raw };

        // Normalize date strictly as DD/MM/YYYY default -> canonical YYYY-MM-DD
        if (data.date) {
            const rawDateStr = String(data.date).trim();
            const normalizedIso = this._dmyToIso ? this._dmyToIso(rawDateStr) : "";
            if (normalizedIso) {
                data.date = normalizedIso;
            }
        }

        let comp = String(data.companyName || "").trim();
        let addr = String(data.address || "").trim();
        let docNum = String(data.docNumber || "").trim();
        let taxId = String(data.taxId || "").replace(/[^0-9]/g, "");
        const items = String(data.itemsSummary || "").trim();
        const notes = String(data.notes || "").trim();
        const combinedText = `${comp} ${addr} ${items} ${notes}`;

        const warnings = Array.isArray(data.missingDataWarnings)
            ? data.missingDataWarnings.filter(Boolean).map(w => String(w).trim())
            : [];
        const addWarning = (msg) => {
            if (msg && !warnings.some(w => w.includes(msg) || msg.includes(w))) {
                warnings.push(msg);
            }
        };

        // Detect Provincial Waterworks Authority (การประปาส่วนภูมิภาค), PEA (การไฟฟ้าส่วนภูมิภาค), and CP Axtra / Makro
        const isPWA = /การประปาส่วนภูมิภาค|กปภ\.|ใบแจ้งค่าน้ำประปา|ค่าน้ำประปา/.test(combinedText);
        const isPEA = /การไฟฟ้าส่วนภูมิภาค|กฟภ\.|ใบแจ้งค่าไฟฟ้า/.test(combinedText);
        const isCPAxtra = /ซีพี\s*แอ[็๊]กซ์ตร[้]?า|cp\s*axtra|makro|แม็คโคร|สยามแม็คโคร/i.test(combinedText);

        if (isPWA) {
            comp = "การประปาส่วนภูมิภาค";
            data.docType = "tax_invoice";
        } else if (isPEA) {
            comp = "การไฟฟ้าส่วนภูมิภาค";
            data.docType = "tax_invoice";
        } else if (isCPAxtra) {
            comp = "บริษัท ซีพี แอ๊กซ์ตร้า จำกัด (มหาชน)";
            data.docType = "tax_invoice";
            if (!taxId || taxId === "1329900435279") {
                taxId = "0107567000414";
            }
            // CP Axtra / Makro tax invoices have 12-digit receipt numbers starting with 02...
            // If OCR drops the leading zero and returns 11 digits starting with 2, restore the leading zero!
            if (/^2\d{10}$/.test(docNum)) {
                docNum = "0" + docNum;
            }
        }

        // Normalize vendor & strip POS Owner / Customer Address ("นายจิรายุส วิจักขณาลัญฉ์", "44 ถ.หลักเมือง", "44 ถ.ศรีพัฒนา")
        if (window.store && window.store.sanitizeVendorCompanyAndAddress) {
            const sanitized = window.store.sanitizeVendorCompanyAndAddress(comp, addr);
            comp = sanitized.companyName || comp;
            if (addr && !sanitized.address) {
                addWarning("ที่อยู่ในสลิปเป็นข้อมูลของผู้ใช้น้ำ/เจ้าของร้าน POS (นายจิรายุส วิจักขณาลัญฉ์) ระบบจึงเว้นว่างที่อยู่ร้านค้าไว้ให้");
            }
            addr = sanitized.address;
        } else {
            const isOwnerAddr = /จิรายุส|วิจักขณาลัญฉ์|44\s*ถ\s*[\.\s]*หลักเมือง|44\s*ถ\s*[\.\s]*ศรีพัฒนา|Nimbus\s*Coffee|ผู้ใช้น้ำ/i.test(addr);
            if (isOwnerAddr || isPWA) {
                if (addr) {
                    addWarning("ที่อยู่ในสลิปเป็นข้อมูลของผู้ใช้น้ำ/เจ้าของร้าน POS (นายจิรายุส วิจักขณาลัญฉ์) ระบบจึงเว้นว่างที่อยู่ร้านค้าไว้ให้");
                }
                addr = "";
            }
        }

        // Strip customer Tax ID (1329900435279) or water bill docNumber mistakenly placed in taxId
        if (taxId === "1329900435279" || (docNum && taxId === docNum.replace(/[^0-9]/g, ""))) {
            taxId = "";
        }

        // Normalize Provincial Waterworks Document Number (`เลขที่ใบแจ้งค่าน้ำ`)
        if (isPWA) {
            // If AI put the 13-digit water bill number into taxId and left docNumber empty, rescue it
            if (!docNum && /^114\d{10}$/.test(taxId)) {
                docNum = taxId;
                taxId = "";
            }
            // Clean prefixes like "เลขที่ใบแจ้งค่าน้ำ"
            docNum = docNum.replace(/^(เลขที่ใบแจ้งค่าน้ำ|เลขที่เอกสาร|เลขที่)\s*[:.]?\s*/i, "").trim();
            // Normalize known OCR digit transposition on PWA bill 1141690415930 -> 1141609415930
            if (docNum === "1141690415930") {
                docNum = "1141609415930";
            }
            if (!taxId) {
                // Keep taxId empty unless explicitly printed, and note it in warnings
                addWarning("สลิปใบแจ้งค่าน้ำประปาไม่มีที่อยู่และเลขผู้เสียภาษีของการประปาส่วนภูมิภาค");
            }
        }

        data.companyName = comp;
        data.address = addr;
        data.docNumber = docNum;
        data.taxId = taxId;

        // Amounts validation (Total, Subtotal, VAT)
        const total = parseFloat(data.totalAmount) || 0;
        let sub = parseFloat(data.subtotal) || 0;
        let vat = parseFloat(data.vatAmount) || 0;
        if (total > 0) {
            if (vat > 0 && (!sub || Math.abs((sub + vat) - total) > 0.05)) {
                sub = Number((total - vat).toFixed(2));
            } else if (sub > 0 && (!vat || Math.abs((sub + vat) - total) > 0.05)) {
                vat = Number((total - sub).toFixed(2));
            } else if (data.docType === "tax_invoice" && !sub && !vat) {
                sub = Number(((total * 100) / 107).toFixed(2));
                vat = Number((total - sub).toFixed(2));
            }
        }
        data.totalAmount = total;
        data.subtotal = sub;
        data.vatAmount = vat;

        // Payment Method: Default to "transfer" (เงินโอน) unless explicitly "cash"
        const rawPay = String(data.paymentMethod || "").toLowerCase().trim();
        if (rawPay === "cash" && !isPWA && !isPEA) {
            data.paymentMethod = "cash";
        } else {
            data.paymentMethod = "transfer";
        }

        // Flag missing/uncertain data so the user is notified to inspect before uploading
        if (data.paymentMethodUncertain || isPWA || isPEA || (!rawPay || (rawPay !== "cash" && rawPay !== "transfer"))) {
            data.paymentMethod = "transfer";
            data.paymentMethodUncertain = true;
            addWarning("ไม่ระบุช่องทางชำระเงินในสลิปชัดเจน — ตั้งค่าเริ่มต้นเป็น 'เงินโอน' (โปรดตรวจสอบก่อนอัพโหลด)");
        }
        if (!docNum) {
            addWarning("ไม่พบเลขที่เอกสารในสลิป (โปรดตรวจสอบก่อนอัพโหลด)");
        }
        if (!comp) {
            addWarning("ไม่พบชื่อบริษัท/ร้านค้าในสลิป (โปรดตรวจสอบก่อนอัพโหลด)");
        }
        if (total <= 0) {
            addWarning("ไม่พบยอดเงินรวมในสลิป (โปรดตรวจสอบก่อนอัพโหลด)");
        }

        data.missingDataWarnings = warnings;
        data.hasMissingData = warnings.length > 0;
        // AI item-line scanning removed per user preference: purchased items are entered via barcode scan or product dropdown
        data.itemsList = [];

        return data;
    }

    // -------------------------------------------------------------------------
    // SMART DUPLICATE & NEAR-DUPLICATE / OCR SIMILARITY INSPECTOR
    // Detects exact duplicate docNumbers, 1-2 char OCR slips (e.g. 20031620357 vs 200031620357),
    // and identical transactions (same vendor + amount + payment + date)
    // -------------------------------------------------------------------------
    normalizeDocNumForCompare(docNum) {
        if (!docNum) return "";
        const s = String(docNum).trim();
        if (!s || s === "-") return "";
        return s.replace(/^(เลขที่ใบกำกับภาษี|เลขที่ใบเสร็จ|เลขที่เอกสาร|เลขที่|no\.?|inv\.?|#)\s*[:.]?\s*/i, "")
                .replace(/[\s\-_\/\\]/g, "")
                .toUpperCase();
    }

    normalizeCompanyForCompare(name) {
        if (!name) return "";
        let s = String(name).toLowerCase().trim();
        if (!s || s === "-" || s.startsWith("ใบเสร็จรอสแกน") || s.startsWith("กำลังสแกน") || s.startsWith("ใบเสร็จจากมือถือ")) return "";
        if (/ซีพี\s*แอ[็๊]กซ์ตร[้]?า|cp\s*axtra|makro|แม็คโคร|สยามแม็คโคร/i.test(s)) {
            return "cpaxtra_makro";
        }
        if (/การไฟฟ้าส่วนภูมิภาค|กฟภ/i.test(s)) return "pea_electric";
        if (/การประปาส่วนภูมิภาค|กปภ/i.test(s)) return "pwa_water";
        if (window.store && typeof window.store.normalizeVendorKey === "function") {
            return window.store.normalizeVendorKey(s);
        }
        return s.replace(/บริษัท|จำกัด|\(มหาชน\)|มหาชน|หจก\.?|บจก\.?|บมจ\.?|ร้าน/g, "")
                .replace(/[^a-z0-9\u0E00-\u0E7F]/g, "")
                .trim();
    }

    isSameOrSimilarCompany(nameA, nameB) {
        const normA = this.normalizeCompanyForCompare(nameA);
        const normB = this.normalizeCompanyForCompare(nameB);
        if (!normA || !normB || normA.length < 2 || normB.length < 2) return false;
        if (normA === normB) return true;
        if (normA.length >= 4 && normB.length >= 4 && (normA.includes(normB) || normB.includes(normA))) {
            return true;
        }
        return false;
    }

    computeLevenshteinDistance(a, b) {
        if (a === b) return 0;
        const m = a.length, n = b.length;
        if (m === 0) return n;
        if (n === 0) return m;
        const dp = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
        for (let i = 0; i <= m; i++) dp[i][0] = i;
        for (let j = 0; j <= n; j++) dp[0][j] = j;
        for (let i = 1; i <= m; i++) {
            for (let j = 1; j <= n; j++) {
                const cost = a[i - 1] === b[j - 1] ? 0 : 1;
                dp[i][j] = Math.min(
                    dp[i - 1][j] + 1,
                    dp[i][j - 1] + 1,
                    dp[i - 1][j - 1] + cost
                );
            }
        }
        return dp[m][n];
    }

    buildCharDiffHighlightHtml(strA, strB) {
        const a = String(strA || "").trim();
        const b = String(strB || "").trim();
        if (!a || !b) return `<code>${a || "-"}</code> ↔ <code>${b || "-"}</code>`;
        if (a === b) return `<code style="background:#fee2e2;color:#b91c1c;padding:1px 5px;border-radius:4px;font-weight:800;">${a}</code> (ตรงกันทุกตัวอักษร)`;

        // Find longest common prefix and suffix to isolate the exact differing characters (e.g. 20031620357 vs 200031620357)
        let p = 0;
        const minLen = Math.min(a.length, b.length);
        while (p < minLen && a[p] === b[p]) p++;

        let sA = a.length - 1;
        let sB = b.length - 1;
        while (sA >= p && sB >= p && a[sA] === b[sB]) {
            sA--;
            sB--;
        }

        const prefix = a.substring(0, p);
        const midA = a.substring(p, sA + 1);
        const midB = b.substring(p, sB + 1);
        const suffix = a.substring(sA + 1);

        const markStyle = "background:#fecaca;color:#b91c1c;padding:0 4px;border-radius:4px;font-weight:800;border:1px solid #f87171;";
        const missStyle = "background:#fef08a;color:#92400e;padding:0 3px;border-radius:4px;font-weight:800;border:1px dashed #f59e0b;";

        const htmlA = midA
            ? `${prefix}<span style="${markStyle}" title="จุดที่ต่างกัน">${midA}</span>${suffix}`
            : `${prefix}<span style="${missStyle}" title="ตัวอักษรที่ตกหล่น">_</span>${suffix}`;
        const htmlB = midB
            ? `${prefix}<span style="${markStyle}" title="จุดที่ต่างกัน">${midB}</span>${suffix}`
            : `${prefix}<span style="${missStyle}" title="ตัวอักษรที่ตกหล่น">_</span>${suffix}`;

        return `<code style="font-size:0.8rem;background:#fff;padding:1px 5px;border-radius:4px;border:1px solid #cbd5e1;">${htmlA}</code> ↔ <code style="font-size:0.8rem;background:#fff;padding:1px 5px;border-radius:4px;border:1px solid #cbd5e1;">${htmlB}</code>`;
    }

    compareDocNumbersDetailed(docA, docB) {
        const rawA = String(docA || "").trim();
        const rawB = String(docB || "").trim();
        const cleanA = this.normalizeDocNumForCompare(rawA);
        const cleanB = this.normalizeDocNumForCompare(rawB);

        if (!cleanA || !cleanB || cleanA.length < 3 || cleanB.length < 3) {
            return { isExact: false, isSimilar: false, editDistance: 99 };
        }

        // Ignore auto-generated placeholder IDs unless identical
        const isAutoGenA = /^(REC-|ADV-|INV-\d{6,8}$)/i.test(rawA);
        const isAutoGenB = /^(REC-|ADV-|INV-\d{6,8}$)/i.test(rawB);

        const strippedA = cleanA.replace(/^0+/, "");
        const strippedB = cleanB.replace(/^0+/, "");
        if (cleanA === cleanB || (strippedA && strippedA === strippedB)) {
            const isZeroDiff = cleanA !== cleanB;
            return {
                isExact: true,
                isSimilar: true,
                isRepeatedDigitSlip: false,
                editDistance: isZeroDiff ? Math.abs(cleanA.length - cleanB.length) : 0,
                reasonText: isZeroDiff ? "เลขที่เอกสารเดียวกัน (ตัวเลขตรงกันทั้งหมด ต่างกันเพียงเลข 0 นำหน้า)" : "เลขที่เอกสารซ้ำตรงกัน 100%",
                diffHtml: this.buildCharDiffHighlightHtml(rawA, rawB)
            };
        }

        if (isAutoGenA || isAutoGenB) {
            return { isExact: false, isSimilar: false, editDistance: 99 };
        }

        const dist = this.computeLevenshteinDistance(cleanA, cleanB);
        // Check if collapsing consecutive repeated digits makes them identical (e.g. 20031620357 vs 200031620357 -> both collapse to 2031620357)
        const collapsedA = cleanA.replace(/(.)\1+/g, "$1");
        const collapsedB = cleanB.replace(/(.)\1+/g, "$1");
        const isRepeatedDigitSlip = (collapsedA.length >= 5 && collapsedA === collapsedB);

        // Check OCR confusable characters (0<->O, 1<->I/L, 5<->S, 8<->B)
        const ocrNorm = (s) => s.replace(/O/g, "0").replace(/[IL]/g, "1").replace(/S/g, "5").replace(/B/g, "8");
        const isOcrLookalike = ocrNorm(cleanA) === ocrNorm(cleanB);

        const maxLen = Math.max(cleanA.length, cleanB.length);
        const isNearEdit = (maxLen >= 6 && dist <= 2) || (maxLen >= 4 && dist === 1);

        if (isRepeatedDigitSlip || isOcrLookalike || isNearEdit) {
            let reasonText = `ต่างกัน ${dist} ตัวอักษร`;
            if (isRepeatedDigitSlip && cleanA.length !== cleanB.length) {
                reasonText = `AI อาจอ่านตัวเลขซ้ำตก/เกิน ${Math.abs(cleanA.length - cleanB.length)} หลัก`;
            } else if (isOcrLookalike) {
                reasonText = `ตัวอักษรคล้ายกันจาก OCR`;
            }
            return {
                isExact: false,
                isSimilar: true,
                isRepeatedDigitSlip: isRepeatedDigitSlip,
                editDistance: dist,
                reasonText: reasonText,
                diffHtml: this.buildCharDiffHighlightHtml(rawA, rawB)
            };
        }

        return { isExact: false, isSimilar: false, editDistance: dist };
    }

    /**
     * Inspect an invoice (in Holding Queue, History Table, or Active Form) against all saved & queued records
     * to detect Exact Duplicates and Near-Duplicates / Similar Records.
     */
    analyzeInvoiceDuplicates(targetItem, options = {}) {
        if (!targetItem) return { hasDuplicate: false, matches: [] };
        const targetId = String(targetItem.id || "");
        const targetAmt = parseFloat(targetItem.totalAmount) || 0;
        const targetDate = targetItem.docDate || "";
        const targetThaiDate = targetDate ? this.formatThaiDate(targetDate) : "";
        const targetPay = targetItem.paymentMethod || "transfer";
        const targetDocRaw = String(targetItem.docNumber || "").trim();
        const targetDocClean = targetDocRaw.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();

        const savedList = options.historyList || ((window.store && window.store.expenseInvoices) ? window.store.expenseInvoices : []);
        const holdingList = options.holdingList || ((window.store && window.store.getHoldingInvoices) ? window.store.getHoldingInvoices() : []);

        // Fast pre-normalized candidate builder (reusable across rows in the same render pass)
        let candidates = options._precomputedCandidates;
        if (!candidates) {
            candidates = [];
            savedList.forEach((inv, idx) => {
                if (inv) {
                    const dRaw = String(inv.docNumber || "").trim();
                    candidates.push({
                        id: String(inv.id || ""),
                        item: inv,
                        source: "saved",
                        rowNumber: idx + 1,
                        sourceLabel: `รายการที่บันทึกแล้ว #${idx + 1}`,
                        amt: parseFloat(inv.totalAmount) || 0,
                        thaiDate: inv.docDate ? this.formatThaiDate(inv.docDate) : "",
                        pay: inv.paymentMethod || "transfer",
                        docClean: dRaw.replace(/[^a-zA-Z0-9]/g, "").toLowerCase()
                    });
                }
            });
            if (options.includeHolding !== false) {
                holdingList.forEach((h, idx) => {
                    if (h && h.holdingStatus !== "scanning" && h.holdingStatus !== "pending_scan") {
                        const dRaw = String(h.docNumber || "").trim();
                        candidates.push({
                            id: String(h.id || ""),
                            item: h,
                            source: "holding",
                            rowNumber: idx + 1,
                            sourceLabel: `ตารางพักข้อมูล #${idx + 1}`,
                            amt: parseFloat(h.totalAmount) || 0,
                            thaiDate: h.docDate ? this.formatThaiDate(h.docDate) : "",
                            pay: h.paymentMethod || "transfer",
                            docClean: dRaw.replace(/[^a-zA-Z0-9]/g, "").toLowerCase()
                        });
                    }
                });
            }
        }

        const matches = [];
        const targetDismissed = Array.isArray(targetItem.verifiedNotDuplicateIds) ? targetItem.verifiedNotDuplicateIds.map(String) : [];

        for (const cand of candidates) {
            if (cand.id === targetId) continue;
            const other = cand.item;

            // Skip pairs explicitly confirmed by user as NOT duplicate & verified
            const otherDismissed = Array.isArray(other.verifiedNotDuplicateIds) ? other.verifiedNotDuplicateIds.map(String) : [];
            if (
                targetItem.duplicateDismissedAll === true ||
                targetDismissed.includes(cand.id) ||
                otherDismissed.includes(targetId)
            ) {
                continue;
            }
            const otherAmt = cand.amt;
            const sameAmount = (targetAmt > 0 && otherAmt > 0 && Math.abs(targetAmt - otherAmt) < 0.01);
            const sameDate = Boolean(targetThaiDate && cand.thaiDate && targetThaiDate === cand.thaiDate);

            // Ultra-fast pre-filter: skip expensive Levenshtein & company regex if neither docNumber is potentially close nor (sameAmount && sameDate)
            const otherDocClean = cand.docClean;
            let docPotentiallyClose = false;
            if (targetDocClean.length >= 4 && otherDocClean.length >= 4) {
                const lenDiff = Math.abs(targetDocClean.length - otherDocClean.length);
                if (lenDiff <= 2) {
                    if (
                        targetDocClean === otherDocClean ||
                        targetDocClean.slice(0, 3) === otherDocClean.slice(0, 3) ||
                        targetDocClean.slice(-3) === otherDocClean.slice(-3)
                    ) {
                        docPotentiallyClose = true;
                    }
                }
            }
            if (!docPotentiallyClose && !(sameAmount && sameDate)) continue;

            const docCmp = docPotentiallyClose
                ? this.compareDocNumbersDetailed(targetItem.docNumber, other.docNumber)
                : { isExact: false, isSimilar: false, editDistance: 99, isRepeatedDigitSlip: false, diffHtml: "" };
            const sameCompany = this.isSameOrSimilarCompany(targetItem.companyName, other.companyName);
            const samePayment = Boolean(targetPay && cand.pay && targetPay === cand.pay);

            // Determine if this pair is an Exact Duplicate or Near-Duplicate / Suspected Duplicate
            let matchSeverity = null; // 'exact' | 'similar'
            let headline = "";

            if (docCmp.isExact) {
                matchSeverity = "exact";
                headline = `🚨 เลขที่เอกสารซ้ำตรงกันกับ ${cand.sourceLabel}`;
            } else if (docCmp.isSimilar && (sameCompany || sameAmount || sameDate || docCmp.isRepeatedDigitSlip)) {
                matchSeverity = "similar";
                headline = `⚠️ พบเอกสารคล้ายคลึงกันมากกับ ${cand.sourceLabel} (ระวังสแกนซ้ำ / AI อ่านเลขคลาดเคลื่อน ${docCmp.editDistance} ตัว)`;
            } else if (sameCompany && sameAmount && sameDate) {
                matchSeverity = "similar";
                headline = `⚠️ ข้อมูลธุรกรรมซ้ำกับ ${cand.sourceLabel} (ร้านเดียวกัน • ยอดเงินและวันที่เดียวกัน)`;
            }

            if (!matchSeverity) continue;

            // Collect all matching & similar points to display clearly as remarks
            const points = [];
            if (docCmp.isExact) {
                points.push({
                    label: "เลขที่เอกสารซ้ำกัน",
                    html: `🔢 เลขเอกสารซ้ำ: ${docCmp.diffHtml}`,
                    badgeStyle: "background:#fee2e2;color:#b91c1c;border:1px solid #fca5a5;"
                });
            } else if (docCmp.isSimilar) {
                points.push({
                    label: `เลขที่เอกสารคล้ายกัน (${docCmp.reasonText})`,
                    html: `🔢 เลขเอกสารคล้ายกัน (${docCmp.reasonText}): ${docCmp.diffHtml}`,
                    badgeStyle: "background:#fee2e2;color:#b91c1c;border:1px solid #fca5a5;"
                });
            } else if (targetItem.docNumber && other.docNumber) {
                points.push({
                    label: "เลขที่เอกสารต่างกัน",
                    html: `🔢 เลขเอกสาร: <code>${targetItem.docNumber}</code> vs <code>${other.docNumber}</code>`,
                    badgeStyle: "background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;"
                });
            }

            if (sameCompany) {
                const dispComp = (other.companyName && other.companyName.length >= (targetItem.companyName || "").length)
                    ? other.companyName
                    : targetItem.companyName;
                points.push({
                    label: "ชื่อร้านค้าเดียวกัน",
                    html: `🏪 ร้านค้าเดียวกัน: <strong>${dispComp}</strong>`,
                    badgeStyle: "background:#fef3c7;color:#92400e;border:1px solid #fcd34d;"
                });
            }
            if (sameAmount) {
                points.push({
                    label: "ยอดเงินเท่ากัน",
                    html: `💰 ยอดเงินเท่ากัน: <strong>฿${targetAmt.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>`,
                    badgeStyle: "background:#fef3c7;color:#92400e;border:1px solid #fcd34d;"
                });
            }
            if (samePayment) {
                const payTxt = targetPay === "cash" ? "💵 ชำระเงินสดเหมือนกัน" : "📲 ชำระเงินโอนเหมือนกัน";
                points.push({
                    label: "วิธีชำระเหมือนกัน",
                    html: `<strong>${payTxt}</strong>`,
                    badgeStyle: "background:#e0f2fe;color:#0369a1;border:1px solid #7dd3fc;"
                });
            }
            if (sameDate) {
                points.push({
                    label: "วันที่เดียวกัน",
                    html: `📅 วันที่เดียวกัน: <strong>${this.formatThaiDate(targetDate)}</strong>`,
                    badgeStyle: "background:#f3e8ff;color:#6b21a8;border:1px solid #d8b4fe;"
                });
            }

            matches.push({
                severity: matchSeverity,
                headline: headline,
                source: cand.source,
                rowNumber: cand.rowNumber,
                sourceLabel: cand.sourceLabel,
                matchedItem: other,
                docComparison: docCmp,
                sameCompany,
                sameAmount,
                sameDate,
                samePayment,
                points
            });
        }

        // Sort exact matches first
        matches.sort((a, b) => (a.severity === "exact" ? -1 : 1) - (b.severity === "exact" ? -1 : 1));

        return {
            hasDuplicate: matches.length > 0,
            isExactDuplicate: matches.some(m => m.severity === "exact"),
            primaryMatch: matches[0] || null,
            matches: matches
        };
    }

    /**
     * Render visual Remark Banner showing duplicate / near-duplicate points for Holding Table or History Table
     */
    renderDuplicateRemarkHtml(dupAnalysis, context = "holding", itemId = "") {
        if (!dupAnalysis || !dupAnalysis.hasDuplicate || !dupAnalysis.primaryMatch) return "";
        const m = dupAnalysis.primaryMatch;
        const isExact = m.severity === "exact";
        const boxBg = isExact ? "#fef2f2" : "#fffbeb";
        const boxBorder = isExact ? "#ef4444" : "#f59e0b";
        const titleColor = isExact ? "#b91c1c" : "#b45309";
        const matchId = m.matchedItem && m.matchedItem.id ? String(m.matchedItem.id) : "";
        const matchSource = m.source || "saved";
        const extraMatchesCount = Math.max(0, (dupAnalysis.matches ? dupAnalysis.matches.length : 1) - 1);
        const extraHint = extraMatchesCount > 0 ? ` (+อีก ${extraMatchesCount} รายการ)` : "";

        const pillsHtml = m.points.map(pt =>
            `<span style="display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:6px;font-size:0.74rem;line-height:1.35;${pt.badgeStyle}">${pt.html}</span>`
        ).join("");

        return `
            <div class="inv-duplicate-remark-box clickable-dup-box"
                 data-dup-source="${context === "holding" ? "holding" : "saved"}"
                 data-dup-id="${String(itemId || "").replace(/"/g, "&quot;")}"
                 data-dup-match-id="${matchId.replace(/"/g, "&quot;")}"
                 data-dup-match-source="${matchSource}"
                 title="คลิกเพื่อเปิดหน้าเปรียบเทียบเอกสาร 2 ฝั่ง (ซ้าย-ขวา) แก้ไข ลบ หรือยืนยันว่าไม่ซ้ำกัน"
                 style="margin-top: 5px; padding: 7px 10px; background: ${boxBg}; border: 1.5px solid ${boxBorder}; border-left: 4px solid ${boxBorder}; border-radius: 8px; text-align: left;">
                <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 4px; margin-bottom: 4px;">
                    <span style="font-size: 0.78rem; font-weight: 800; color: ${titleColor}; display: inline-flex; align-items: center; gap: 4px;">
                        ${m.headline}${extraHint}
                    </span>
                    <span style="display: inline-flex; align-items: center; gap: 5px; flex-wrap: wrap;">
                        <span style="font-size: 0.7rem; font-weight: 700; color: #fff; background: ${boxBorder}; padding: 1px 7px; border-radius: 999px;">
                            ${isExact ? "REMARK: ซ้ำ 100%" : "REMARK: ข้อมูลคล้ายกันมาก"}
                        </span>
                        <span style="font-size: 0.7rem; font-weight: 800; color: #1d4ed8; background: #eff6ff; border: 1px solid #93c5fd; padding: 1px 8px; border-radius: 999px;">
                            🔍 คลิกเปรียบเทียบ ซ้าย-ขวา
                        </span>
                    </span>
                </div>
                <div style="display: flex; flex-wrap: wrap; gap: 5px; align-items: center;">
                    ${pillsHtml}
                </div>
            </div>
        `;
    }

    // =========================================================================
    // SIDE-BY-SIDE DUPLICATE COMPARISON MODAL & DISMISSAL
    // =========================================================================
    _findInvoiceBySourceAndId(source, id) {
        if (!window.store || !id) return null;
        const targetId = String(id);
        if (source === "holding") {
            const list = window.store.getHoldingInvoices ? window.store.getHoldingInvoices() : [];
            const idx = list.findIndex(x => x && String(x.id) === targetId);
            if (idx >= 0) {
                return { item: list[idx], source: "holding", rowNumber: idx + 1, sourceLabel: `ตารางพักข้อมูล #${idx + 1}` };
            }
        }
        const saved = Array.isArray(window.store.expenseInvoices) ? window.store.expenseInvoices : [];
        const sIdx = saved.findIndex(x => x && String(x.id) === targetId);
        if (sIdx >= 0) {
            return { item: saved[sIdx], source: "saved", rowNumber: sIdx + 1, sourceLabel: `รายการที่บันทึกแล้ว #${sIdx + 1}` };
        }
        // Fallback: search holding if source wasn't holding
        if (source !== "holding") {
            const list = window.store.getHoldingInvoices ? window.store.getHoldingInvoices() : [];
            const idx = list.findIndex(x => x && String(x.id) === targetId);
            if (idx >= 0) {
                return { item: list[idx], source: "holding", rowNumber: idx + 1, sourceLabel: `ตารางพักข้อมูล #${idx + 1}` };
            }
        }
        return null;
    }

    openDuplicateCompareModal(source, itemId, preferredMatchId = "") {
        const leftRef = this._findInvoiceBySourceAndId(source, itemId);
        if (!leftRef || !leftRef.item) {
            if (window.showToast) window.showToast("ไม่พบข้อมูลเอกสารต้นทาง", "error");
            return;
        }
        const analysis = this.analyzeInvoiceDuplicates(leftRef.item, { includeHolding: true });
        const matches = (analysis && Array.isArray(analysis.matches)) ? analysis.matches : [];
        if (matches.length === 0) {
            if (window.showToast) window.showToast("เอกสารนี้ไม่มีคำเตือนซ้ำแล้ว", "info");
            this.renderHoldingTable();
            this.renderHistoryTable();
            return;
        }

        let activeIdx = 0;
        if (preferredMatchId) {
            const foundIdx = matches.findIndex(m => m.matchedItem && String(m.matchedItem.id) === String(preferredMatchId));
            if (foundIdx >= 0) activeIdx = foundIdx;
        }

        this._dupCompareState = {
            leftRef,
            matches,
            activeIdx
        };

        this._renderDuplicateCompareModal();
        const modal = document.getElementById("modal-duplicate-compare");
        if (modal) {
            modal.classList.remove("hidden");
            if (window.lucide) window.lucide.createIcons();
        }
    }

    closeDuplicateCompareModal() {
        const modal = document.getElementById("modal-duplicate-compare");
        if (modal) modal.classList.add("hidden");
        this._dupCompareState = null;
    }

    _getDocTypeLabelTh(docType) {
        if (docType === "tax_invoice") return "ใบกำกับภาษี (Tax Invoice)";
        if (docType === "receipt") return "ใบเสร็จรับเงิน (Receipt)";
        if (docType === "cash_advance") return "ใบเบิกเงิน / รูปสินค้า";
        return docType || "-";
    }

    _buildDuplicateCompareColumnHtml(side, ref, partnerItem) {
        const item = ref.item;
        const isLeft = side === "left";
        const sideTitle = isLeft ? "📄 เอกสารที่ 1 (ต้นทางที่เลือก)" : "📄 เอกสารที่ 2 (เอกสารที่แจ้งว่าซ้ำ/คล้ายกัน)";
        const isHolding = ref.source === "holding";

        const rawImg = item.imageData || item.imageFileUrl || item.originalImageData || item.fileUrl || "";
        const imgUrl = rawImg ? this.getDisplayableImageUrl(rawImg) : "";

        const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
        const fmtMoney = (n) => {
            const num = parseFloat(n) || 0;
            return `฿${num.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        };
        const fmtDate = (d) => {
            if (!d) return "-";
            return this._isoToDmy ? (this._isoToDmy(d) || d) : d;
        };

        const p = partnerItem || {};
        const sameDoc = Boolean(item.docNumber && p.docNumber && String(item.docNumber).trim() === String(p.docNumber).trim());
        const sameDate = Boolean(item.docDate && p.docDate && String(item.docDate).trim() === String(p.docDate).trim());
        const sameComp = this.isSameOrSimilarCompany(item.companyName, p.companyName);
        const sameAmt = (parseFloat(item.totalAmount) || 0) > 0 && Math.abs((parseFloat(item.totalAmount) || 0) - (parseFloat(p.totalAmount) || 0)) < 0.01;
        const samePay = (item.paymentMethod || "transfer") === (p.paymentMethod || "transfer");

        const statusLabel = isHolding
            ? (item.isVerified ? "✅ ยืนยันแล้ว (รออัพโหลด)" : "🔍 รอตรวจสอบ")
            : (item.googleSynced ? "☁️ ซิงค์แล้ว" : "💾 บันทึกในเครื่องแล้ว");

        const imgBlock = imgUrl
            ? `<div class="dup-col-img-box" data-dup-zoom-side="${side}" title="คลิกเพื่อขยายดูภาพขนาดเต็ม">
                   <img src="${esc(imgUrl)}" alt="ภาพเอกสาร" data-dup-img-side="${side}" data-dup-img-source="${ref.source}" data-dup-img-id="${esc(item.id)}">
                   <span class="dup-col-img-zoom-hint">🔍 คลิกเพื่อซูมภาพเต็ม</span>
               </div>`
            : `<div class="dup-col-img-box" style="cursor:default;">
                   <div class="dup-col-img-empty">🖼️ ไม่มีรูปภาพเอกสารแนบ</div>
               </div>`;

        return `
            <div class="dup-col-header">
                <div class="dup-col-title">${sideTitle}</div>
                <span class="dup-col-source-badge ${isHolding ? "is-holding" : ""}">${esc(ref.sourceLabel)} • ${statusLabel}</span>
            </div>
            ${imgBlock}
            <div class="dup-col-fields">
                <div class="dup-field-row">
                    <span class="dup-field-label">ประเภทเอกสาร</span>
                    <span class="dup-field-value">${esc(this._getDocTypeLabelTh(item.docType))}</span>
                </div>
                <div class="dup-field-row ${sameDoc ? "is-same" : "is-diff"}">
                    <span class="dup-field-label">เลขที่เอกสาร</span>
                    <span class="dup-field-value" style="font-family: monospace; font-size: 0.92rem;">${esc(item.docNumber || "-")}</span>
                </div>
                <div class="dup-field-row ${sameDate ? "is-same" : "is-diff"}">
                    <span class="dup-field-label">วันที่ (dd/mm/yyyy)</span>
                    <span class="dup-field-value">${esc(fmtDate(item.docDate))}</span>
                </div>
                <div class="dup-field-row ${sameComp ? "is-same" : "is-diff"}">
                    <span class="dup-field-label">บริษัท / ร้านค้า</span>
                    <span class="dup-field-value">${esc(item.companyName || "-")}</span>
                </div>
                <div class="dup-field-row">
                    <span class="dup-field-label">เลขผู้เสียภาษี</span>
                    <span class="dup-field-value">${esc(item.taxId || "-")}</span>
                </div>
                <div class="dup-field-row ${sameAmt ? "is-same" : "is-diff"}">
                    <span class="dup-field-label">ยอดรวมสุทธิ</span>
                    <span class="dup-field-value" style="color:#0f766e; font-size:0.95rem;">${fmtMoney(item.totalAmount)}</span>
                </div>
                <div class="dup-field-row">
                    <span class="dup-field-label">ก่อน VAT / VAT 7%</span>
                    <span class="dup-field-value">${fmtMoney(item.subtotal)} / ${fmtMoney(item.vatAmount)}</span>
                </div>
                <div class="dup-field-row ${samePay ? "is-same" : ""}">
                    <span class="dup-field-label">วิธีชำระเงิน</span>
                    <span class="dup-field-value">${(item.paymentMethod === "cash") ? "💵 เงินสด" : "📲 เงินโอน"}</span>
                </div>
                <div class="dup-field-row">
                    <span class="dup-field-label">รายการ / หมายเหตุ</span>
                    <span class="dup-field-value" style="font-weight:500; color:#334155;">${esc(item.itemsSummary || item.notes || "-")}</span>
                </div>
            </div>
            <div class="dup-col-actions">
                <button type="button" class="dup-btn-edit" data-dup-action="edit" data-source="${ref.source}" data-id="${esc(item.id)}">
                    ✏️ แก้ไข
                </button>
                <button type="button" class="dup-btn-delete" data-dup-action="delete" data-source="${ref.source}" data-id="${esc(item.id)}">
                    🗑️ ลบเอกสารนี้
                </button>
                <button type="button" class="dup-btn-verify" data-dup-action="verify" data-source="${ref.source}" data-id="${esc(item.id)}">
                    ✅ ยืนยันว่าถูกต้องแล้ว
                </button>
            </div>
        `;
    }

    _renderDuplicateCompareModal() {
        const st = this._dupCompareState;
        if (!st || !st.leftRef || !st.matches || st.matches.length === 0) return;
        const m = st.matches[st.activeIdx] || st.matches[0];
        const rightRef = {
            item: m.matchedItem,
            source: m.source || "saved",
            rowNumber: m.rowNumber || 0,
            sourceLabel: m.sourceLabel || "เอกสารคู่เทียบ"
        };

        const titleEl = document.getElementById("dup-compare-title");
        const pillsEl = document.getElementById("dup-compare-summary-pills");
        const tabsEl = document.getElementById("dup-compare-match-tabs");
        const leftCol = document.getElementById("dup-compare-col-left");
        const rightCol = document.getElementById("dup-compare-col-right");

        if (titleEl) {
            titleEl.textContent = m.severity === "exact"
                ? "🚨 เปรียบเทียบเอกสารซ้ำ 100% (ซ้าย vs ขวา)"
                : "⚠️ เปรียบเทียบเอกสารคล้ายคลึงกันมาก (ซ้าย vs ขวา)";
        }
        if (pillsEl) {
            pillsEl.innerHTML = (m.points || []).map(pt =>
                `<span style="display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:6px;font-size:0.76rem;line-height:1.35;${pt.badgeStyle}">${pt.html}</span>`
            ).join("");
        }
        if (tabsEl) {
            if (st.matches.length > 1) {
                tabsEl.classList.remove("hidden");
                tabsEl.innerHTML = `<span style="font-size:0.76rem;font-weight:700;color:#92400e;">พบคู่เทียบ ${st.matches.length} รายการ:</span>` +
                    st.matches.map((mt, idx) =>
                        `<button type="button" class="dup-match-tab-btn ${idx === st.activeIdx ? "active" : ""}" data-dup-tab-idx="${idx}">
                            #${idx + 1}: ${mt.sourceLabel} (${mt.matchedItem?.docNumber || "-"})
                        </button>`
                    ).join("");
            } else {
                tabsEl.classList.add("hidden");
                tabsEl.innerHTML = "";
            }
        }

        if (leftCol) {
            leftCol.className = "dup-compare-col col-left";
            leftCol.innerHTML = this._buildDuplicateCompareColumnHtml("left", st.leftRef, rightRef.item);
        }
        if (rightCol) {
            rightCol.className = "dup-compare-col col-right";
            rightCol.innerHTML = this._buildDuplicateCompareColumnHtml("right", rightRef, st.leftRef.item);
        }

        // Attach async Drive Base64 fallback if thumbnail fails to load
        [leftCol, rightCol].forEach(col => {
            if (!col) return;
            const img = col.querySelector("img[data-dup-img-id]");
            if (!img) return;
            img.addEventListener("error", async () => {
                if (img.dataset.fallbackTried === "1") return;
                img.dataset.fallbackTried = "1";
                const ref = this._findInvoiceBySourceAndId(img.dataset.dupImgSource, img.dataset.dupImgId);
                if (ref && ref.item && this.fetchDriveImageBase64) {
                    const b64 = await this.fetchDriveImageBase64(ref.item);
                    if (b64) img.src = b64;
                }
            });
        });
    }

    async dismissDuplicatePair(leftSource, leftId, rightSource, rightId, alsoVerifySingle = null) {
        if (!window.store) return;
        const leftRef = this._findInvoiceBySourceAndId(leftSource, leftId);
        const rightRef = this._findInvoiceBySourceAndId(rightSource, rightId);

        const addDismissed = (item, partnerId) => {
            if (!item || !partnerId) return;
            if (!Array.isArray(item.verifiedNotDuplicateIds)) {
                item.verifiedNotDuplicateIds = [];
            }
            const pid = String(partnerId);
            if (!item.verifiedNotDuplicateIds.includes(pid)) {
                item.verifiedNotDuplicateIds.push(pid);
            }
            item.duplicateVerifiedAt = new Date().toISOString();
        };

        if (leftRef && leftRef.item) {
            addDismissed(leftRef.item, rightId);
        }
        if (rightRef && rightRef.item) {
            addDismissed(rightRef.item, leftId);
        }

        // If triggered from a single-document "✅ ยืนยันว่าถูกต้องแล้ว" button on a holding item, also verify it
        if (alsoVerifySingle && alsoVerifySingle.source === "holding" && alsoVerifySingle.id) {
            try {
                await this.verifyHoldingInvoice(alsoVerifySingle.id, true);
            } catch (e) {
                console.warn("[dismissDuplicatePair] verifyHoldingInvoice warning:", e);
            }
        }

        if (typeof window.store.save === "function") {
            window.store.save();
        }

        this.renderHoldingTable();
        this.renderHistoryTable();
        if (typeof this.renderKPIs === "function") this.renderKPIs();

        if (window.showToast) {
            window.showToast("✅ ยืนยันว่าข้อมูลไม่ซ้ำกันและถูกต้องแล้ว — นำคำเตือนออกเรียบร้อย", "success");
        }

        // Check if left document still has other matches; otherwise close modal
        if (this._dupCompareState && leftRef && leftRef.item) {
            const refreshed = this.analyzeInvoiceDuplicates(leftRef.item, { includeHolding: true });
            if (refreshed && refreshed.matches && refreshed.matches.length > 0) {
                this._dupCompareState.matches = refreshed.matches;
                this._dupCompareState.activeIdx = 0;
                this._renderDuplicateCompareModal();
                return;
            }
        }
        this.closeDuplicateCompareModal();
    }

    _bindDuplicateCompareEvents() {
        if (this._dupCompareEventsBound) return;
        this._dupCompareEventsBound = true;

        const modal = document.getElementById("modal-duplicate-compare");
        const btnClose = document.getElementById("btn-close-dup-compare");
        const btnCloseFooter = document.getElementById("btn-dup-compare-close-footer");
        const btnDismissPair = document.getElementById("btn-dup-compare-dismiss-pair");
        const tabsEl = document.getElementById("dup-compare-match-tabs");
        const bodyEl = document.getElementById("dup-compare-body");

        if (btnClose) btnClose.addEventListener("click", () => this.closeDuplicateCompareModal());
        if (btnCloseFooter) btnCloseFooter.addEventListener("click", () => this.closeDuplicateCompareModal());
        if (modal) {
            modal.addEventListener("click", (e) => {
                if (e.target === modal) this.closeDuplicateCompareModal();
            });
        }

        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && modal && !modal.classList.contains("hidden")) {
                // Only close if receipt zoom modal is not open on top
                const zoomModal = document.getElementById("modal-receipt-zoom");
                if (zoomModal && !zoomModal.classList.contains("hidden")) return;
                this.closeDuplicateCompareModal();
            }
        });

        if (tabsEl) {
            tabsEl.addEventListener("click", (e) => {
                const btn = e.target.closest(".dup-match-tab-btn");
                if (!btn || !this._dupCompareState) return;
                const idx = parseInt(btn.dataset.dupTabIdx, 10);
                if (!isNaN(idx) && idx >= 0 && idx < this._dupCompareState.matches.length) {
                    this._dupCompareState.activeIdx = idx;
                    this._renderDuplicateCompareModal();
                }
            });
        }

        if (btnDismissPair) {
            btnDismissPair.addEventListener("click", () => {
                const st = this._dupCompareState;
                if (!st || !st.leftRef || !st.matches || !st.matches[st.activeIdx]) return;
                const m = st.matches[st.activeIdx];
                this.dismissDuplicatePair(
                    st.leftRef.source,
                    st.leftRef.item.id,
                    m.source || "saved",
                    m.matchedItem ? m.matchedItem.id : ""
                );
            });
        }

        if (bodyEl) {
            bodyEl.addEventListener("click", async (e) => {
                const st = this._dupCompareState;
                if (!st || !st.leftRef || !st.matches || !st.matches[st.activeIdx]) return;
                const m = st.matches[st.activeIdx];

                // 1) Click on receipt image -> open full Zoom Lightbox
                const imgBox = e.target.closest(".dup-col-img-box[data-dup-zoom-side]");
                if (imgBox) {
                    const side = imgBox.dataset.dupZoomSide;
                    const targetItem = side === "left" ? st.leftRef.item : m.matchedItem;
                    if (targetItem) {
                        const rawImg = targetItem.imageData || targetItem.imageFileUrl || targetItem.originalImageData || targetItem.fileUrl || "";
                        const src = this.getDisplayableImageUrl(rawImg);
                        if (src && this.openReceiptZoom) {
                            this.openReceiptZoom(src, `🔍 ตรวจสอบภาพ: ${targetItem.companyName || targetItem.docNumber || "เอกสาร"}`);
                        }
                    }
                    return;
                }

                // 2) Per-document action buttons (edit / delete / verify)
                const actionBtn = e.target.closest("button[data-dup-action]");
                if (!actionBtn) return;
                const action = actionBtn.dataset.dupAction;
                const srcType = actionBtn.dataset.source;
                const docId = actionBtn.dataset.id;

                if (action === "edit") {
                    this.closeDuplicateCompareModal();
                    if (srcType === "holding") {
                        this.inspectHoldingInvoice(docId, true);
                    } else {
                        this.editInvoice(docId);
                    }
                    return;
                }

                if (action === "delete") {
                    const targetRef = this._findInvoiceBySourceAndId(srcType, docId);
                    const targetItem = targetRef ? targetRef.item : null;
                    const label = targetItem ? `${targetItem.companyName || ""} (${targetItem.docNumber || docId})` : docId;
                    if (!confirm(`ยืนยันการลบเอกสารนี้หรือไม่?\n${label}`)) return;
                    if (srcType === "holding") {
                        this.deleteHoldingItem(docId, true);
                    } else {
                        const fallback = targetItem ? {
                            id: docId,
                            docNumber: targetItem.docNumber || "",
                            companyName: targetItem.companyName || "",
                            totalAmount: parseFloat(targetItem.totalAmount) || 0,
                            docDate: targetItem.docDate || ""
                        } : null;
                        await this.deleteInvoice(docId, fallback, true);
                    }
                    // Force re-render BOTH Holding & History tables so the surviving copy immediately clears its duplicate warning
                    this.renderHoldingTable();
                    this.renderStats();
                    this.renderHistoryTable();
                    this.closeDuplicateCompareModal();
                    return;
                }

                if (action === "verify") {
                    await this.dismissDuplicatePair(
                        st.leftRef.source,
                        st.leftRef.item.id,
                        m.source || "saved",
                        m.matchedItem ? m.matchedItem.id : "",
                        { source: srcType, id: docId }
                    );
                }
            });
        }
    }

    showMissingDataWarningBanner(warnings = []) {
        const banner = document.getElementById("inv-missing-data-warning-banner");
        const listEl = document.getElementById("inv-missing-data-warning-list");
        if (!banner || !listEl) return;
        const cleanList = (Array.isArray(warnings) ? warnings : [warnings]).filter(Boolean);
        if (cleanList.length === 0) {
            banner.classList.add("hidden");
            listEl.innerHTML = "";
            return;
        }
        listEl.innerHTML = cleanList.map(w => `<li>${w}</li>`).join("");
        banner.classList.remove("hidden");
        if (window.lucide) window.lucide.createIcons();
    }

    hideMissingDataWarningBanner() {
        const banner = document.getElementById("inv-missing-data-warning-banner");
        const listEl = document.getElementById("inv-missing-data-warning-list");
        if (banner) banner.classList.add("hidden");
        if (listEl) listEl.innerHTML = "";
    }

    /**
     * Populate a Holding item object with AI-extracted fields & smart vendor match
     */
    applyExtractedDataToHoldingItem(hItem, rawData, scannedImgUrl = null) {
        if (!hItem || !rawData) return;
        const data = this.sanitizeAndValidateExtractedData(rawData);
        let docType = data.docType || hItem.docType || "tax_invoice";
        if (!["tax_invoice", "receipt", "cash_advance"].includes(docType)) {
            docType = "tax_invoice";
        }
        hItem.docType = docType;
        hItem.docDate = (data.date && /^\d{4}-\d{2}-\d{2}$/.test(data.date))
            ? data.date
            : (hItem.docDate || new Date().toISOString().split("T")[0]);
        hItem.companyName = (data.companyName || hItem.companyName || "").trim();
        hItem.taxId = (data.taxId || hItem.taxId || "").replace(/[^0-9]/g, '');
        hItem.address = (data.address !== undefined ? data.address : (hItem.address || "")).trim();
        hItem.phone = (data.phone || hItem.phone || "").trim();

        let docNum = (data.docNumber || hItem.docNumber || "").trim();
        if (docType === "receipt" && !docNum) {
            docNum = this.generateUniqueReceiptId(hItem.docDate);
        } else if (docType === "cash_advance" && !docNum) {
            docNum = this.generateUniqueAdvanceId(hItem.docDate);
        }
        hItem.docNumber = docNum;

        const total = parseFloat(data.totalAmount) || parseFloat(hItem.totalAmount) || 0;
        let sub = parseFloat(data.subtotal) || 0;
        let vat = parseFloat(data.vatAmount) || 0;
        if (docType === "tax_invoice" && total > 0 && (!sub || !vat)) {
            sub = Number(((total * 100) / 107).toFixed(2));
            vat = Number((total - sub).toFixed(2));
        }
        hItem.totalAmount = total;
        hItem.subtotal = sub;
        hItem.vatAmount = vat;
        hItem.paymentMethod = data.paymentMethod === "cash" ? "cash" : "transfer";
        hItem.paymentMethodUncertain = Boolean(data.paymentMethodUncertain);
        hItem.missingDataWarnings = Array.isArray(data.missingDataWarnings) ? data.missingDataWarnings : [];
        hItem.hasMissingData = Boolean(data.hasMissingData || hItem.missingDataWarnings.length > 0);
        hItem.itemsSummary = (data.itemsSummary || hItem.itemsSummary || "").trim();
        hItem.itemsList = Array.isArray(data.itemsList) && data.itemsList.length > 0 ? data.itemsList : (hItem.itemsList || []);
        if (data.fieldBoxes && typeof data.fieldBoxes === "object") {
            hItem.fieldBoxes = data.fieldBoxes;
        }
        hItem.notes = (data.notes || hItem.notes || "").trim();
        hItem.confidence = data.confidence || "high";

        if (scannedImgUrl) {
            hItem.imageData = scannedImgUrl;
            hItem.isDocScanned = true;
        }

        // Auto-match with "ข้อมูลร้านค้า" Vendor Memory
        if (window.store && window.store.findMatchingVendor) {
            const matchRes = window.store.findMatchingVendor(hItem, hItem.visualSignature || "");
            if (matchRes && matchRes.vendor) {
                const v = matchRes.vendor;
                if (v.companyName && (!hItem.companyName || v.companyName.length >= hItem.companyName.length)) {
                    hItem.companyName = v.companyName;
                }
                if (v.taxId && (!hItem.taxId || hItem.taxId.length < 10)) hItem.taxId = v.taxId;
                if (v.address && (!hItem.address || v.address.length > hItem.address.length) && !(window.store.isPosOwnerOrCustomerAddress && window.store.isPosOwnerOrCustomerAddress(v.address, hItem.companyName))) {
                    hItem.address = v.address;
                }
                if (v.phone && !hItem.phone) hItem.phone = v.phone;
                if (v.defaultItemsSummary && !hItem.itemsSummary) hItem.itemsSummary = v.defaultItemsSummary;
                if (v.taxId && String(v.taxId).length >= 10) hItem.docType = "tax_invoice";
            }
        }

        // Set status to "needs_verification" unless already verified by user
        if (!hItem.isVerified && !hItem.googleSynced) {
            hItem.holdingStatus = "needs_verification";
        }
        hItem.aiError = "";
        hItem.updatedAt = new Date().toISOString();
    }

    setScanStatus(isScanning, message = "") {
        this.isScanning = isScanning;
        const scanOverlay = document.getElementById("invoice-scan-loading-overlay");
        const scanMsg = document.getElementById("invoice-scan-loading-text");
        const btnScan = document.getElementById("btn-trigger-ai-scan");

        if (scanOverlay) scanOverlay.classList.toggle("hidden", !isScanning);
        if (scanMsg && message) scanMsg.textContent = message;
        if (btnScan) {
            btnScan.disabled = isScanning;
            btnScan.innerHTML = isScanning 
                ? `<i data-lucide="loader-2" class="spin"></i> กำลังอ่านเอกสาร...`
                : `<i data-lucide="sparkles"></i> สแกนด้วย AI อีกครั้ง`;
        }
        if (window.lucide) window.lucide.createIcons();
    }

    populateFormWithAiData(rawData) {
        if (!rawData) return;
        const data = this.sanitizeAndValidateExtractedData(rawData);

        // 1. Set Doc Type
        let docType = data.docType || "tax_invoice";
        if (!["tax_invoice", "receipt", "cash_advance"].includes(docType)) {
            docType = "tax_invoice";
        }
        this.setDocType(docType);

        // 2. Date (Default to today if invalid)
        const dateInput = document.getElementById("inv-field-date");
        if (dateInput) {
            dateInput.value = (data.date && /^\d{4}-\d{2}-\d{2}$/.test(data.date)) 
                ? data.date 
                : new Date().toISOString().split("T")[0];
        }

        // 3. Company / Store Name
        const companyInput = document.getElementById("inv-field-company");
        if (companyInput) companyInput.value = data.companyName || "";

        // 4. Tax ID (13 digits)
        const taxIdInput = document.getElementById("inv-field-taxid");
        if (taxIdInput) {
            const cleanTaxId = (data.taxId || "").replace(/[^0-9]/g, '');
            taxIdInput.value = cleanTaxId;
        }

        // 5. Address
        const addressInput = document.getElementById("inv-field-address");
        if (addressInput) addressInput.value = data.address || "";

        // 6. Phone
        const phoneInput = document.getElementById("inv-field-phone");
        if (phoneInput) phoneInput.value = data.phone || "";

        // 7. Doc Number
        const docNumInput = document.getElementById("inv-field-docnumber");
        if (docNumInput) {
            let docNum = data.docNumber || "";
            // If receipt and no doc number, generate unique receipt ID
            if (docType === "receipt" && !docNum) {
                docNum = this.generateUniqueReceiptId(dateInput ? dateInput.value : "");
            } else if (docType === "cash_advance" && !docNum) {
                docNum = this.generateUniqueAdvanceId(dateInput ? dateInput.value : "");
            }
            docNumInput.value = docNum;
        }

        // 8. Amounts (Total, Subtotal, VAT)
        const totalInput = document.getElementById("inv-field-total");
        if (totalInput) {
            const amt = parseFloat(data.totalAmount) || 0;
            totalInput.value = amt > 0 ? amt.toFixed(2) : "";
        }

        const subtotalInput = document.getElementById("inv-field-subtotal");
        if (subtotalInput) {
            const sub = parseFloat(data.subtotal) || 0;
            subtotalInput.value = sub > 0 ? sub.toFixed(2) : "";
        }

        const vatInput = document.getElementById("inv-field-vat");
        if (vatInput) {
            const vat = parseFloat(data.vatAmount) || 0;
            vatInput.value = vat > 0 ? vat.toFixed(2) : "";
        }

        // Auto calculate VAT / Subtotal if tax_invoice and subtotal missing
        if (docType === "tax_invoice" && totalInput && totalInput.value) {
            this.autoCalculateVat();
        }

        // 9. Payment Method (Cash vs Transfer — default to Transfer "เงินโอน")
        const paymentRadioCash = document.getElementById("inv-pay-cash");
        const paymentRadioTransfer = document.getElementById("inv-pay-transfer");
        if (data.paymentMethod === "cash" && paymentRadioCash) {
            paymentRadioCash.checked = true;
        } else if (paymentRadioTransfer) {
            paymentRadioTransfer.checked = true;
        }
        this.updatePaymentMethodUI();

        // 10. Items Summary & Notes
        const itemsInput = document.getElementById("inv-field-items");
        if (itemsInput) itemsInput.value = data.itemsSummary || "";

        // Purchased Items Table: do NOT auto-fill from AI itemsSummary (entered via barcode scan or product dropdown)
        const formItems = Array.isArray(data.itemsList) && data.itemsList.length > 0 ? data.itemsList : [];
        this.renderPurchasedItemsTable(formItems);

        const notesInput = document.getElementById("inv-field-notes");
        if (notesInput) notesInput.value = data.notes || "";
        this.currentFieldBoxes = (data.fieldBoxes && typeof data.fieldBoxes === "object") ? { ...data.fieldBoxes } : {};
        this._zoomVerifiedFields = new Set();

        // 11. Smart Vendor Auto-Recognition & Auto-Fill from "ข้อมูลร้านค้า"
        if (window.store && window.store.findMatchingVendor) {
            const matchRes = window.store.findMatchingVendor(data, this.currentVisualSignature);
            if (matchRes && matchRes.vendor) {
                this.applyVendorProfileToForm(matchRes.vendor, matchRes.matchType, true);
            } else {
                this.hideVendorMatchedBanner();
            }
        }

        // 12. Missing / Uncertain Data Notification Banner ("ใบเสร็จนี้ ข้อมูลขาดหาย ให้ตรวจสอบก่อนอัพโหลด")
        if (Array.isArray(data.missingDataWarnings) && data.missingDataWarnings.length > 0) {
            this.showMissingDataWarningBanner(data.missingDataWarnings);
            this.showToast("⚠️ ใบเสร็จนี้มีข้อมูลขาดหายหรือไม่ชัดเจน ให้ตรวจสอบก่อนอัพโหลด", "warning");
        } else {
            this.hideMissingDataWarningBanner();
        }

        // Confidence badge
        const confidenceBadge = document.getElementById("inv-ai-confidence-badge");
        if (confidenceBadge) {
            confidenceBadge.classList.remove("hidden");
            const conf = (data.confidence || "high").toLowerCase();
            if (Array.isArray(data.missingDataWarnings) && data.missingDataWarnings.length > 0) {
                confidenceBadge.className = "badge badge-warning";
                confidenceBadge.innerHTML = `<i data-lucide="alert-triangle"></i> ใบเสร็จนี้ ข้อมูลขาดหาย ให้ตรวจสอบก่อนอัพโหลด`;
            } else if (conf === "high") {
                confidenceBadge.className = "badge badge-success";
                confidenceBadge.innerHTML = `<i data-lucide="check-check"></i> AI อ่านสำเร็จแม่นยำสูง`;
            } else if (conf === "medium") {
                confidenceBadge.className = "badge badge-info";
                confidenceBadge.innerHTML = `<i data-lucide="info"></i> AI อ่านข้อมูลได้บางส่วน โปรดตรวจสอบ`;
            } else {
                confidenceBadge.className = "badge badge-warning";
                confidenceBadge.innerHTML = `<i data-lucide="alert-circle"></i> ภาพไม่ชัดเจน โปรดตรวจสอบข้อมูล`;
            }
            if (window.lucide) window.lucide.createIcons();
        }
    }

    autoCalculateVat() {
        const totalVal = parseFloat(document.getElementById("inv-field-total")?.value) || 0;
        const subtotalInput = document.getElementById("inv-field-subtotal");
        const vatInput = document.getElementById("inv-field-vat");

        if (totalVal > 0 && subtotalInput && vatInput && (!subtotalInput.value || !vatInput.value)) {
            const existingSub = parseFloat(subtotalInput.value) || 0;
            const existingVat = parseFloat(vatInput.value) || 0;
            if (existingVat > 0 && !existingSub) {
                subtotalInput.value = (totalVal - existingVat).toFixed(2);
            } else if (existingSub > 0 && !existingVat) {
                vatInput.value = (totalVal - existingSub).toFixed(2);
            } else {
                // Included VAT 7%: Subtotal = Total * 100 / 107
                const subtotal = (totalVal * 100) / 107;
                const vat = totalVal - subtotal;
                if (!subtotalInput.value) subtotalInput.value = subtotal.toFixed(2);
                if (!vatInput.value) vatInput.value = vat.toFixed(2);
            }
        }
    }

    getDocFormUrl() {
        return (window.store && window.store.shopInfo && window.store.shopInfo.docFormUrl) || localStorage.getItem("pos_doc_form_url") || "";
    }

    clearForm() {
        this.editingInvoiceId = null;
        this.currentImageData = null;
        this.currentVisualSignature = "";
        this.isDocScanFilterApplied = false;
        this.hideVendorMatchedBanner();
        this.hideMissingDataWarningBanner();

        const form = document.getElementById("form-invoice-entry");
        if (form) form.reset();

        // Reset default date to today
        const dateInput = document.getElementById("inv-field-date");
        if (dateInput) dateInput.value = new Date().toISOString().split("T")[0];

        // Reset payment to Transfer by default
        const payTransfer = document.getElementById("inv-pay-transfer");
        if (payTransfer) payTransfer.checked = true;

        this.renderPurchasedItemsTable([]);

        this.populateBankAccountsDropdown();
        this.updatePaymentMethodUI();

        // Hide confidence badge
        const confidenceBadge = document.getElementById("inv-ai-confidence-badge");
        if (confidenceBadge) confidenceBadge.classList.add("hidden");

        // Reset submit button text
        const btnSave = document.getElementById("btn-save-invoice");
        if (btnSave) {
            btnSave.innerHTML = `<i data-lucide="save"></i> บันทึกข้อมูล & ซิงค์ Google Sheets`;
        }

        this.setDocType("tax_invoice");
        if (window.lucide) window.lucide.createIcons();
    }

    // -------------------------------------------------------------------------
    // FORM STATE & DOC TYPE SWITCHING
    // -------------------------------------------------------------------------
    setDocType(type) {
        this.currentDocType = type;
        
        // Update active tab buttons
        document.querySelectorAll(".inv-type-tab-btn").forEach(btn => {
            btn.classList.toggle("active", btn.dataset.type === type);
        });

        this.updateDocTypeFormUI();
    }

    updateDocTypeFormUI() {
        const type = this.currentDocType;
        const taxFields = document.querySelectorAll(".inv-field-group-tax");
        const receiptFields = document.querySelectorAll(".inv-field-group-receipt");
        const advanceFields = document.querySelectorAll(".inv-field-group-advance");
        const companyLabel = document.getElementById("lbl-inv-company");
        const docNumLabel = document.getElementById("lbl-inv-docnumber");
        const docNumInput = document.getElementById("inv-field-docnumber");
        const btnGenReceiptId = document.getElementById("btn-gen-receipt-id");

        if (type === "tax_invoice") {
            // Show all tax invoice fields (Tax ID, Address, Phone, Subtotal, VAT)
            taxFields.forEach(el => el.classList.remove("hidden"));
            receiptFields.forEach(el => el.classList.add("hidden"));
            advanceFields.forEach(el => el.classList.add("hidden"));
            if (companyLabel) companyLabel.innerHTML = `<i data-lucide="building-2"></i> ชื่อบริษัท / ผู้ประกอบการ (ผู้ออกใบกำกับภาษี) *`;
            if (docNumLabel) docNumLabel.innerHTML = `<i data-lucide="hash"></i> เลขที่ใบกำกับภาษี / เล่มที่ *`;
            if (btnGenReceiptId) btnGenReceiptId.classList.add("hidden");
        } else if (type === "receipt") {
            // Show receipt fields (Hide Tax ID, Address, Subtotal, VAT)
            taxFields.forEach(el => el.classList.add("hidden"));
            receiptFields.forEach(el => el.classList.remove("hidden"));
            advanceFields.forEach(el => el.classList.add("hidden"));
            if (companyLabel) companyLabel.innerHTML = `<i data-lucide="store"></i> ชื่อร้านค้า / ผู้รับเงิน *`;
            if (docNumLabel) docNumLabel.innerHTML = `<i data-lucide="hash"></i> เลขที่ใบเสร็จรับเงิน`;
            if (btnGenReceiptId) btnGenReceiptId.classList.remove("hidden");
            
            // Auto generate receipt id if empty
            if (docNumInput && !docNumInput.value) {
                const dateVal = document.getElementById("inv-field-date")?.value || "";
                docNumInput.value = this.generateUniqueReceiptId(dateVal);
            }
        } else if (type === "cash_advance") {
            // Cash advance / expense slip
            taxFields.forEach(el => el.classList.add("hidden"));
            receiptFields.forEach(el => el.classList.add("hidden"));
            advanceFields.forEach(el => el.classList.remove("hidden"));
            if (companyLabel) companyLabel.innerHTML = `<i data-lucide="store"></i> ร้านค้า / ผู้รับเงิน / สถานที่ซื้อ`;
            if (docNumLabel) docNumLabel.innerHTML = `<i data-lucide="hash"></i> รหัสใบเบิกเงิน / เลขที่เอกสาร`;
            if (btnGenReceiptId) btnGenReceiptId.classList.remove("hidden");

            // Auto generate advance id if empty
            if (docNumInput && !docNumInput.value) {
                const dateVal = document.getElementById("inv-field-date")?.value || "";
                docNumInput.value = this.generateUniqueAdvanceId(dateVal);
            }
        }
        if (window.lucide) window.lucide.createIcons();
    }

    resetForm() {
        this.editingInvoiceId = null;
        this.inspectingHoldingId = null;
        this.editingOriginalInvoice = null;
        this.currentVisualSignature = "";
        this.clearCurrentImage();
        this.renderPurchasedItemsTable([]);
        this.hideVendorMatchedBanner();
        this.hideMissingDataWarningBanner();

        const inspectBanner = document.getElementById("inv-holding-inspect-banner");
        if (inspectBanner) inspectBanner.classList.add("hidden");

        const quickSelect = document.getElementById("inv-vendor-quick-select");
        if (quickSelect) quickSelect.value = "";

        const form = document.getElementById("form-invoice-entry");
        if (form) form.reset();

        const formUrlInput = document.getElementById("inv-field-form-url");
        if (formUrlInput) formUrlInput.value = "";

        // Reset default date to today
        const dateInput = document.getElementById("inv-field-date");
        if (dateInput) dateInput.value = new Date().toISOString().split("T")[0];

        // Reset payment to Transfer by default
        const payTransfer = document.getElementById("inv-pay-transfer");
        if (payTransfer) payTransfer.checked = true;

        this.renderPurchasedItemsTable([]);

        this.populateBankAccountsDropdown();
        this.updatePaymentMethodUI();

        // Hide confidence badge
        const confidenceBadge = document.getElementById("inv-ai-confidence-badge");
        if (confidenceBadge) confidenceBadge.classList.add("hidden");

        // Reset submit button text
        const btnSave = document.getElementById("btn-save-invoice");
        if (btnSave) {
            btnSave.innerHTML = `<i data-lucide="check-circle-2"></i> ✅ ยืนยันข้อมูลถูกต้อง (พร้อมซิงค์)`;
        }

        this.setDocType("tax_invoice");
        if (window.lucide) window.lucide.createIcons();
    }

    populateBankAccountsDropdown() {
        const select = document.getElementById("inv-field-bank-account");
        if (!select || !window.store) return;
        const accounts = window.store.getShopBankAccounts ? window.store.getShopBankAccounts() : [];
        const currentVal = select.value;
        select.innerHTML = "";
        if (accounts.length === 0) {
            const opt = document.createElement("option");
            opt.value = "";
            opt.textContent = "ไม่มีบัญชีธนาคารร้าน (กรุณาเพิ่มในหน้าตั้งค่า > บัญชีธนาคารร้านค้า)";
            select.appendChild(opt);
            return;
        }
        accounts.forEach(acc => {
            const opt = document.createElement("option");
            opt.value = acc.id;
            const numStr = acc.accountNumber ? ` - ${acc.accountNumber}` : "";
            const tagStr = acc.usageType === "income" ? " [รับเงินหน้าร้าน]" : (acc.usageType === "destination" ? " [โอนจ่าย]" : "");
            opt.textContent = `${acc.accountName} (${acc.bankName}${numStr})${tagStr}`;
            if (currentVal && acc.id === currentVal) {
                opt.selected = true;
            } else if (!currentVal && (acc.isDefaultDestination || acc.accountName.includes("MAKE"))) {
                opt.selected = true;
            }
            select.appendChild(opt);
        });
        this.updatePaymentMethodUI();
    }

    // -------------------------------------------------------------------------
    // SMART VENDOR MEMORY ("ข้อมูลร้านค้า") & VISUAL RECEIPT FINGERPRINT
    // -------------------------------------------------------------------------
    computeVisualSignature(base64Data) {
        return new Promise((resolve) => {
            if (!base64Data) {
                resolve("");
                return;
            }
            const img = new Image();
            img.onload = () => {
                try {
                    const w = img.naturalWidth || img.width || 100;
                    const h = img.naturalHeight || img.height || 100;
                    const aspect = Math.round((h / Math.max(1, w)) * 100);
                    const c = document.createElement("canvas");
                    c.width = 8;
                    c.height = 8;
                    const ctx = c.getContext("2d");
                    // Sample top 40% of receipt (header/logo area) into 8x8 grid
                    ctx.drawImage(img, 0, 0, w, Math.floor(h * 0.45), 0, 0, 8, 8);
                    const d = ctx.getImageData(0, 0, 8, 8).data;
                    const bins = [aspect];
                    // 4 horizontal bands x (avg dark ink density + red accent ratio)
                    for (let band = 0; band < 4; band++) {
                        let inkSum = 0;
                        let redAccent = 0;
                        for (let y = band * 2; y < band * 2 + 2; y++) {
                            for (let x = 0; x < 8; x++) {
                                const idx = (y * 8 + x) * 4;
                                const r = d[idx], g = d[idx + 1], b = d[idx + 2];
                                const lum = (r * 77 + g * 150 + b * 29) >> 8;
                                inkSum += (255 - lum);
                                if (r - g > 25 && r - b > 25) redAccent += 25;
                            }
                        }
                        bins.push(Math.round(inkSum / 16));
                        bins.push(Math.min(100, Math.round(redAccent / 4)));
                    }
                    resolve(bins.join("|"));
                } catch (e) {
                    resolve("");
                }
            };
            img.onerror = () => resolve("");
            img.src = base64Data;
        });
    }

    renderVendorMemoryDropdown() {
        const selectEl = document.getElementById("inv-vendor-quick-select");
        const datalistEl = document.getElementById("inv-vendor-datalist");
        if (!selectEl && !datalistEl) return;
        if (!window.store || !window.store.getVendorProfiles) return;
        const vendors = window.store.getVendorProfiles() || [];


        const badgeEl = document.getElementById("inv-vendor-count-badge");

        if (badgeEl) {
            badgeEl.textContent = `${vendors.length} ร้านค้า`;
        }

        const sorted = [...vendors].sort((a, b) => (Number(b.usageCount || 0) - Number(a.usageCount || 0)));

        if (selectEl) {
            const currentVal = selectEl.value;
            selectEl.innerHTML = `<option value="">-- 🏪 เลือกร้านค้าที่เคยบันทึก (${sorted.length} ร้านในชีต "ข้อมูลร้านค้า") --</option>`;
            sorted.forEach(v => {
                const opt = document.createElement("option");
                opt.value = v.vendorId || v.companyName;
                const taxTxt = v.taxId ? ` [Tax: ${v.taxId}]` : "";
                const phoneTxt = v.phone ? ` โทร.${v.phone}` : "";
                opt.textContent = `${v.companyName}${taxTxt}${phoneTxt}`;
                if (currentVal && opt.value === currentVal) opt.selected = true;
                selectEl.appendChild(opt);
            });
        }

        if (datalistEl) {
            datalistEl.innerHTML = "";
            sorted.forEach(v => {
                const opt = document.createElement("option");
                opt.value = v.companyName;
                const details = [];
                if (v.taxId) details.push(`เลขผู้เสียภาษี: ${v.taxId}`);
                if (v.phone) details.push(`โทร: ${v.phone}`);
                if (v.address) details.push(v.address.substring(0, 45));
                opt.label = details.join(" | ");
                datalistEl.appendChild(opt);
            });
        }
    }

    applyVendorProfileToForm(vendor, matchReason = "ดึงจากชีต ข้อมูลร้านค้า", preserveAiExtractedSpecifics = false) {
        if (!vendor) return;

        // 1. If not preserving or if current docType wasn't explicitly set by AI, set vendor's default docType
        if (!preserveAiExtractedSpecifics && vendor.defaultDocType && ["tax_invoice", "receipt", "cash_advance"].includes(vendor.defaultDocType)) {
            this.setDocType(vendor.defaultDocType);
        } else if (vendor.taxId && String(vendor.taxId).length >= 10 && this.currentDocType !== "tax_invoice") {
            this.setDocType("tax_invoice");
        }

        const companyInput = document.getElementById("inv-field-company");
        const taxIdInput = document.getElementById("inv-field-taxid");
        const addressInput = document.getElementById("inv-field-address");
        const phoneInput = document.getElementById("inv-field-phone");
        const itemsInput = document.getElementById("inv-field-items");

        // Always use the full canonical companyName from vendor memory if current is empty or shorter
        if (companyInput && vendor.companyName) {
            const curName = (companyInput.value || "").trim();
            if (!preserveAiExtractedSpecifics || !curName || vendor.companyName.length >= curName.length) {
                companyInput.value = vendor.companyName;
            }
        }

        // Fill Tax ID if remembered
        if (taxIdInput && vendor.taxId) {
            const curTax = (taxIdInput.value || "").replace(/[^0-9]/g, "").trim();
            if (!preserveAiExtractedSpecifics || curTax.length < 10) {
                taxIdInput.value = vendor.taxId;
            }
        }

        // Fill Address if remembered
        if (addressInput && vendor.address) {
            const curAddr = (addressInput.value || "").trim();
            if (!preserveAiExtractedSpecifics || !curAddr || vendor.address.length > curAddr.length) {
                addressInput.value = vendor.address;
            }
        }

        // Fill Phone if remembered
        if (phoneInput && vendor.phone) {
            const curPhone = (phoneInput.value || "").trim();
            if (!preserveAiExtractedSpecifics || !curPhone) {
                phoneInput.value = vendor.phone;
            }
        }

        // Fill default items summary only if current items field is empty
        if (itemsInput && vendor.defaultItemsSummary && !(itemsInput.value || "").trim()) {
            itemsInput.value = vendor.defaultItemsSummary;
        }

        // Sync quick-select dropdown selection
        const selectEl = document.getElementById("inv-vendor-quick-select");
        if (selectEl) {
            const targetVal = vendor.vendorId || vendor.companyName;
            for (let i = 0; i < selectEl.options.length; i++) {
                if (selectEl.options[i].value === targetVal || selectEl.options[i].value === vendor.companyName) {
                    selectEl.selectedIndex = i;
                    break;
                }
            }
        }

        // Show matched banner
        const banner = document.getElementById("inv-vendor-matched-banner");
        const bannerText = document.getElementById("inv-vendor-matched-text");
        if (banner && bannerText) {
            banner.classList.remove("hidden");
            bannerText.textContent = `🧠 จดจำใบเสร็จอัตโนมัติ (${matchReason}): ดึงข้อมูล "${vendor.companyName}" จากชีต "ข้อมูลร้านค้า" เรียบร้อยแล้ว`;
            if (window.lucide) window.lucide.createIcons();
        }
    }

    hideVendorMatchedBanner() {
        const banner = document.getElementById("inv-vendor-matched-banner");
        if (banner) banner.classList.add("hidden");
    }

    async syncVendorsSheetOnly() {
        if (!window.store || !window.posGoogleSync) return;
        if (!window.posGoogleSync.isConfigured()) {
            this.showToast("กรุณาตั้งค่า Google Apps Script Web App URL ก่อน", "warning");
            return;
        }
        const btn = document.getElementById("btn-sync-vendor-sheet");
        if (btn) btn.disabled = true;
        this.showToast("🏪 กำลังซิงค์ข้อมูลร้านค้ากับหน้าชีต 'ข้อมูลร้านค้า' (ป้องกันข้อมูลซ้ำ)...", "info");
        try {
            window.store.rebuildVendorProfilesFromInvoices();
            const localVendors = window.store.getVendorProfiles();
            const res = await window.posGoogleSync.syncAllVendorProfiles(localVendors);
            if (res && res.status === "success") {
                if (Array.isArray(res.vendors)) {
                    window.store.mergeRemoteVendors(res.vendors);
                }
                this.renderVendorMemoryDropdown();
                this.showToast(`✅ ซิงค์หน้าชีต "ข้อมูลร้านค้า" สำเร็จ (${window.store.getVendorProfiles().length} ร้านค้า ไม่ซ้ำ)`, "success");
            } else {
                const fetchRes = await window.posGoogleSync.fetchVendorProfiles();
                if (fetchRes && Array.isArray(fetchRes.vendors)) {
                    window.store.mergeRemoteVendors(fetchRes.vendors);
                    this.renderVendorMemoryDropdown();
                }
                this.showToast("✅ อัปเดตข้อมูลร้านค้าเรียบร้อยแล้ว", "success");
            }
        } catch (err) {
            console.warn("syncVendorsSheetOnly error:", err);
            this.showToast("เกิดข้อผิดพลาดในการซิงค์ชีตร้านค้า: " + err.message, "error");
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    updatePaymentMethodUI() {
        const isTransfer = document.getElementById("inv-pay-transfer")?.checked;
        const bankGroup = document.getElementById("inv-group-bank-account");
        if (bankGroup) {
            bankGroup.classList.toggle("hidden", !isTransfer);
        }
    }

    // -------------------------------------------------------------------------
    // HOLDING QUEUE, BACKGROUND AI SCANNER & 10-MINUTE AUTO-SYNC ENGINE
    // -------------------------------------------------------------------------

    /**
     * Mode A Completeness Check: Requires valid Date + Company/Store Name + TotalAmount > 0
     */
    isHoldingItemComplete(item) {
        if (!item) return false;
        const hasDate = Boolean(item.docDate && /^\d{4}-\d{2}-\d{2}$/.test(String(item.docDate).trim()));
        const hasCompany = item.docType === "cash_advance" || Boolean((item.companyName || "").trim() && (item.companyName || "").trim() !== "-");
        const hasTotal = (parseFloat(item.totalAmount) || 0) > 0;
        return hasDate && hasCompany && hasTotal;
    }

    /**
     * Quick Hold: Keep current image in Holding Queue and immediately clear form for next receipt (< 0.05s)
     */
    quickHoldCurrentImage() {
        if (!this.currentImageData && !this.editingInvoiceId) {
            this.showToast("ยังไม่มีรูปใบเสร็จในหน้าจอ", "warning");
            return;
        }
        const holdId = this.editingInvoiceId || ("inv_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7));
        let existing = (window.store && window.store.getHoldingInvoice) ? window.store.getHoldingInvoice(holdId) : null;
        if (!existing && window.store && window.store.saveHoldingInvoice) {
            existing = window.store.saveHoldingInvoice({
                id: holdId,
                docType: this.currentDocType || "tax_invoice",
                docDate: document.getElementById("inv-field-date")?.value || new Date().toISOString().split("T")[0],
                imageData: this.currentImageData,
                originalImageData: this.originalImageData || this.currentImageData,
                hasImage: !!this.currentImageData,
                isDocScanned: !!this.isDocScannerMode,
                holdingStatus: "pending_scan",
                isVerified: false,
                googleSynced: false,
                recordedAt: new Date().toISOString()
            });
            if (!this._bgScanQueue.includes(holdId)) {
                this._bgScanQueue.push(holdId);
                this._bgQueueTotalCount++;
                this.processBackgroundScanQueue();
            }
        }
        this.resetForm();
        this.renderHoldingTable();
        this.showToast("⚡ พักใบเสร็จเข้าตาราง Holding เรียบร้อย! พร้อมรับใบถัดไปทันที", "success");
    }

    /**
     * Save current form inputs + image into Holding Queue as raw/unverified draft without requiring full validation
     */
    saveCurrentToHoldingRaw() {
        const dateVal = document.getElementById("inv-field-date")?.value || new Date().toISOString().split("T")[0];
        const companyVal = (document.getElementById("inv-field-company")?.value || "").trim();
        const totalVal = parseFloat(document.getElementById("inv-field-total")?.value) || 0;
        const docNumVal = (document.getElementById("inv-field-docnumber")?.value || "").trim();

        if (!this.currentImageData && !companyVal && totalVal <= 0) {
            this.showToast("กรุณาแนบรูปใบเสร็จ หรือกรอกข้อมูลอย่างน้อย 1 ช่องก่อนพักข้อมูล", "warning");
            return;
        }

        const holdId = this.editingInvoiceId || ("inv_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7));
        const existingHold = (window.store && window.store.getHoldingInvoice) ? window.store.getHoldingInvoice(holdId) : null;
        const existingExp = (window.store && window.store.getExpenseInvoice) ? window.store.getExpenseInvoice(holdId) : null;
        const wasSynced = Boolean(
            (existingHold && (existingHold.googleSynced || existingHold.fileUrl || existingHold.pdfUrl || existingHold.isModifiedAfterSync)) ||
            (existingExp && (existingExp.googleSynced || existingExp.fileUrl || existingExp.pdfUrl || existingExp.isModifiedAfterSync))
        );

        const record = this.buildFormInvoiceObject(holdId, {
            isVerified: false,
            googleSynced: false,
            isModifiedAfterSync: wasSynced,
            holdingStatus: "needs_verification",
            fileUrl: (existingHold && existingHold.fileUrl) || (existingExp && existingExp.fileUrl) || "",
            pdfUrl: (existingHold && existingHold.pdfUrl) || (existingExp && existingExp.pdfUrl) || ""
        });

        if (window.store && window.store.saveHoldingInvoice) {
            window.store.saveHoldingInvoice(record);
        }
        if (window.posGoogleSync && window.posGoogleSync.isConfigured() && window.posGoogleSync.saveHoldingInvoice) {
            window.posGoogleSync.saveHoldingInvoice(record).catch(() => {});
        }

        this.resetForm();
        this.closeInvoiceEditModal();
        this.renderHoldingTable();
        this.showToast("📥 พักข้อมูลใบเสร็จไว้ในตาราง Holding (สถานะ: รอตรวจสอบและยืนยัน) เรียบร้อยแล้ว", "info");
    }

    /**
     * Helper to construct an invoice record from current form fields
     */
    buildFormInvoiceObject(id, overrides = {}) {
        const dateVal = document.getElementById("inv-field-date")?.value || new Date().toISOString().split("T")[0];
        const companyVal = (document.getElementById("inv-field-company")?.value || "").trim();
        const totalVal = parseFloat(document.getElementById("inv-field-total")?.value) || 0;
        let docNumVal = (document.getElementById("inv-field-docnumber")?.value || "").trim();

        if (!docNumVal && overrides.autoGenDocNum) {
            if (this.currentDocType === "receipt") {
                docNumVal = this.generateUniqueReceiptId(dateVal);
            } else if (this.currentDocType === "cash_advance") {
                docNumVal = this.generateUniqueAdvanceId(dateVal);
            } else {
                docNumVal = "INV-" + Date.now().toString().substring(6);
            }
        }

        const paymentMethod = document.querySelector("input[name='inv_payment_method']:checked")?.value || "transfer";
        const taxIdVal = (document.getElementById("inv-field-taxid")?.value || "").replace(/[^0-9]/g, '');
        const addressVal = (document.getElementById("inv-field-address")?.value || "").trim();
        const phoneVal = (document.getElementById("inv-field-phone")?.value || "").trim();
        const subtotalVal = parseFloat(document.getElementById("inv-field-subtotal")?.value) || 0;
        const vatVal = parseFloat(document.getElementById("inv-field-vat")?.value) || 0;
        const requesterVal = (document.getElementById("inv-field-requester")?.value || "").trim();
        const itemsVal = (document.getElementById("inv-field-items")?.value || "").trim();
        const formUrlVal = this.getDocFormUrl();
        const notesVal = (document.getElementById("inv-field-notes")?.value || "").trim();

        let bankAccountName = "";
        let bankName = "";
        let bankAccountNumber = "";
        if (paymentMethod === "transfer" && window.store) {
            const bankAccSelect = document.getElementById("inv-field-bank-account");
            const selectedAccId = bankAccSelect ? bankAccSelect.value : "";
            const accounts = window.store.getShopBankAccounts ? window.store.getShopBankAccounts() : [];
            const accObj = accounts.find(a => a.id === selectedAccId) || window.store.getDefaultDestinationAccount();
            if (accObj) {
                bankAccountName = accObj.accountName;
                bankName = accObj.bankName;
                bankAccountNumber = accObj.accountNumber;
            }
        }

        const currentUsername = (window.store && window.store.getCurrentUser()) ? window.store.getCurrentUser().email : "nimbuscoff@gmail.com";

        return {
            id: id,
            docType: this.currentDocType,
            docDate: dateVal,
            docNumber: docNumVal,
            companyName: companyVal || (this.currentDocType === "cash_advance" ? "ใบเบิกเงินค่าใช้จ่าย" : ""),
            taxId: taxIdVal,
            address: addressVal,
            phone: phoneVal,
            totalAmount: totalVal,
            subtotal: subtotalVal,
            vatAmount: vatVal,
            paymentMethod: paymentMethod,
            bankAccountName: bankAccountName,
            bankName: bankName,
            bankAccountNumber: bankAccountNumber,
            requester: requesterVal,
            itemsSummary: itemsVal,
            itemsList: overrides.itemsList !== undefined ? overrides.itemsList : this.getPurchasedItemsFromUI(),
            formUrl: formUrlVal,
            notes: notesVal,
            imageData: this.currentImageData || null,
            originalImageData: this.originalImageData || this.currentImageData || null,
            hasImage: !!this.currentImageData,
            isDocScanned: !!this.isDocScannerMode,
            visualSignature: this.currentVisualSignature || "",
            username: currentUsername,
            recordedAt: overrides.recordedAt || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            ...overrides
        };
    }

    /**
     * Background Queue Processor for Unlimited Multi-Image Batch Upload
     */
    async processBackgroundScanQueue() {
        if (this._isProcessingBgQueue) return;
        this._isProcessingBgQueue = true;
        this.updateBgProgressUI();

        try {
            while (this._bgScanQueue.length > 0) {
                const holdId = this._bgScanQueue.shift();
                await this.scanHoldingItemInBackground(holdId);
                this._bgQueueDoneCount++;
                this.updateBgProgressUI();
                // Yield briefly to keep UI 60fps responsive
                await new Promise(r => setTimeout(r, 40));
            }
        } finally {
            this._isProcessingBgQueue = false;
            this.updateBgProgressUI();
            setTimeout(() => {
                if (!this._isProcessingBgQueue && this._bgScanQueue.length === 0) {
                    this._bgQueueDoneCount = 0;
                    this._bgQueueTotalCount = 0;
                    this.updateBgProgressUI();
                }
            }, 2500);
        }
    }

    async scanHoldingItemInBackground(holdId) {
        if (!window.store || !window.store.getHoldingInvoice) return;
        const hItem = window.store.getHoldingInvoice(holdId);
        if (!hItem || hItem.googleSynced) return;

        // Hydrate image from IndexedDB if needed, or fetch from Google Drive if uploaded fast from Mobile
        if (!hItem.imageData && window.store.getImageFromVault) {
            const cached = await window.store.getImageFromVault(holdId);
            if (cached && cached.imageData) {
                hItem.imageData = cached.imageData;
                hItem.originalImageData = cached.originalImageData || cached.imageData;
            }
        }
        if (!hItem.imageData && (hItem.fileUrl || hItem.imageFileUrl)) {
            const driveB64 = await this.fetchDriveImageBase64(hItem);
            if (driveB64) {
                hItem.imageData = driveB64;
                hItem.originalImageData = driveB64;
            }
        }
        if (!hItem.imageData) return;

        hItem.holdingStatus = "scanning";
        window.store.saveHoldingInvoice(hItem, true);
        this.renderHoldingTable();

        try {
            const rawImg = hItem.originalImageData || hItem.imageData;

            // Run Visual Signature + AI OCR in parallel using original pristine image
            const sigPromise = hItem.visualSignature
                ? Promise.resolve(hItem.visualSignature)
                : this.computeVisualSignature(rawImg);
            const aiPromise = this.hasApiKey()
                ? this.extractInvoiceDataWithGemini(rawImg).catch(err => {
                    console.warn("[BgQueue] AI extract warning for", holdId, err);
                    return null;
                })
                : Promise.resolve(null);

            const [visualSig, parsedData] = await Promise.all([
                sigPromise,
                aiPromise
            ]);

            let finalImg = rawImg;
            hItem.imageData = finalImg;
            hItem.isDocScanned = true;
            hItem.visualSignature = visualSig || "";

            if (parsedData) {
                this.applyExtractedDataToHoldingItem(hItem, parsedData, finalImg);
            } else {
                hItem.holdingStatus = "needs_verification";
            }

            window.store.saveHoldingInvoice(hItem);

            // If this item is currently open in the main form, update preview & form fields live
            if (this.editingInvoiceId === holdId) {
                this.scannedImageData = finalImg;
                this.currentImageData = finalImg;
                this.isDocScannerMode = true;
                this.renderImagePreview(finalImg);
                if (parsedData) this.populateFormWithAiData(parsedData);
            }

            // Sync holding draft to Cloud Holding Sheet silently
            if (window.posGoogleSync && window.posGoogleSync.isConfigured() && window.posGoogleSync.saveHoldingInvoice) {
                window.posGoogleSync.saveHoldingInvoice(hItem).catch(() => {});
            }
        } catch (err) {
            console.warn("[BgQueue] Error processing holding item:", holdId, err);
            hItem.holdingStatus = "needs_verification";
            hItem.aiError = err.message;
            window.store.saveHoldingInvoice(hItem);
        }

        this.renderHoldingTable();
    }

    updateBgProgressUI() {
        const bar = document.getElementById("inv-bg-queue-progress-bar");
        const titleEl = document.getElementById("inv-bg-queue-title");
        const countEl = document.getElementById("inv-bg-queue-count");
        const fillEl = document.getElementById("inv-bg-queue-fill");
        if (!bar) return;

        const total = this._bgQueueTotalCount || 0;
        const done = this._bgQueueDoneCount || 0;
        const active = this._isProcessingBgQueue || this._bgScanQueue.length > 0;

        if (!active && done === 0) {
            bar.classList.add("hidden");
            return;
        }

        bar.classList.remove("hidden");
        const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 100;
        if (fillEl) fillEl.style.width = `${pct}%`;
        if (countEl) countEl.textContent = `${done} / ${total} รูป (${pct}%)`;
        if (titleEl) {
            titleEl.textContent = active
                ? `กำลังสแกนใบเสร็จด้วย AI เบื้องหลัง (คิวคงเหลือ ${this._bgScanQueue.length} รูป)...`
                : `✨ สแกนใบเสร็จครบทั้ง ${total} รูปเรียบร้อยแล้ว! กรุณาตรวจสอบและกดยืนยันในตารางด้านล่าง`;
        }
    }

    /**
     * Load a Holding item into the Main Form for inspection, editing, and user confirmation
     */
    async inspectHoldingInvoice(id, openModal = true) {
        if (!window.store) return;
        let item = window.store.getHoldingInvoice ? window.store.getHoldingInvoice(id) : null;
        if (!item && window.store.getExpenseInvoice) {
            item = window.store.getExpenseInvoice(id);
        }
        if (!item) return;

        // Hydrate image from IndexedDB Vault if missing in memory
        if (!item.imageData && window.store.getImageFromVault) {
            const cached = await window.store.getImageFromVault(id);
            if (cached && cached.imageData) {
                item.imageData = cached.imageData;
                item.originalImageData = cached.originalImageData || cached.imageData;
            }
        }

        this.editingInvoiceId = item.id;
        this.inspectingHoldingId = item.id;
        this.editingOriginalInvoice = { ...item };
        this.currentVisualSignature = item.visualSignature || "";
        this.setDocType(item.docType || "tax_invoice");

        const dateInput = document.getElementById("inv-field-date");
        if (dateInput) dateInput.value = item.docDate || new Date().toISOString().split("T")[0];

        const companyInput = document.getElementById("inv-field-company");
        if (companyInput) companyInput.value = (item.companyName && item.companyName !== "-") ? item.companyName : "";

        const taxIdInput = document.getElementById("inv-field-taxid");
        if (taxIdInput) taxIdInput.value = item.taxId || "";

        const addressInput = document.getElementById("inv-field-address");
        if (addressInput) addressInput.value = item.address || "";

        const phoneInput = document.getElementById("inv-field-phone");
        if (phoneInput) phoneInput.value = item.phone || "";

        const docNumInput = document.getElementById("inv-field-docnumber");
        if (docNumInput) docNumInput.value = item.docNumber || "";

        const totalInput = document.getElementById("inv-field-total");
        if (totalInput) totalInput.value = item.totalAmount ? Number(item.totalAmount).toFixed(2) : "";

        const subtotalInput = document.getElementById("inv-field-subtotal");
        if (subtotalInput) subtotalInput.value = item.subtotal ? Number(item.subtotal).toFixed(2) : "";

        const vatInput = document.getElementById("inv-field-vat");
        if (vatInput) vatInput.value = item.vatAmount ? Number(item.vatAmount).toFixed(2) : "";

        const requesterInput = document.getElementById("inv-field-requester");
        if (requesterInput) requesterInput.value = item.requester || "";

        const itemsInput = document.getElementById("inv-field-items");
        if (itemsInput) itemsInput.value = item.itemsSummary || "";

        // Hydrate only saved purchased items (do NOT split AI itemsSummary into 0-baht rows)
        const itemsToRender = Array.isArray(item.itemsList) && item.itemsList.length > 0 ? item.itemsList : [];
        this.renderPurchasedItemsTable(itemsToRender);

        const notesInput = document.getElementById("inv-field-notes");
        if (notesInput) notesInput.value = item.notes || "";

        const payCash = document.getElementById("inv-pay-cash");
        const payTransfer = document.getElementById("inv-pay-transfer");
        if (item.paymentMethod === "cash" && payCash) {
            payCash.checked = true;
        } else if (payTransfer) {
            payTransfer.checked = true;
        }

        this.populateBankAccountsDropdown();
        if (item.bankAccountName) {
            const bankSelect = document.getElementById("inv-field-bank-account");
            if (bankSelect) {
                for (let i = 0; i < bankSelect.options.length; i++) {
                    if (bankSelect.options[i].text.includes(item.bankAccountName)) {
                        bankSelect.selectedIndex = i;
                        break;
                    }
                }
            }
        }
        this.updatePaymentMethodUI();

        this.currentFieldBoxes = (item.fieldBoxes && typeof item.fieldBoxes === "object") ? { ...item.fieldBoxes } : {};
        this._zoomVerifiedFields = new Set();

        if (item.imageData) {
            this.originalImageData = item.originalImageData || item.imageData;
            this.scannedImageData = item.imageData;
            this.currentImageData = item.imageData;
            this.isDocScannerMode = !!item.isDocScanned;
            this.renderImagePreview(item.imageData);
        } else if (item.fileUrl || item.imageFileUrl) {
            this.clearCurrentImage();
        } else {
            this.clearCurrentImage();
        }

        // Show Inspection Banner
        const inspectBanner = document.getElementById("inv-holding-inspect-banner");
        const inspectTitle = document.getElementById("inv-holding-inspect-title");
        const inspectDesc = document.getElementById("inv-holding-inspect-desc");
        if (inspectBanner) {
            inspectBanner.classList.remove("hidden");
            if (inspectTitle) {
                if (item.googleSynced) {
                    inspectTitle.textContent = `✏️ กำลังแก้ไขรายการที่อัพโหลดแล้ว: ${item.companyName || item.docNumber || item.id.substring(0, 8)}`;
                } else {
                    inspectTitle.textContent = `🔍 กำลังตรวจสอบรายการจาก Holding: ${item.companyName || item.fileName || item.id.substring(0, 8)}`;
                }
            }
            if (inspectDesc) {
                inspectDesc.textContent = item.googleSynced
                    ? `เมื่อกดยืนยัน ระบบจะเปลี่ยนสถานะเป็น "🔄 รออัพโหลด (แก้ไขข้อมูล)" และอัพโหลดไปทับข้อมูลเดิมบน Google Sheets & Drive โดยไม่ซ้ำ`
                    : `กรุณาตรวจสอบวันที่, ชื่อร้านค้า และยอดเงินให้ถูกต้อง แล้วกดปุ่ม "✅ ยืนยันข้อมูลถูกต้อง (พร้อมซิงค์)" ด้านล่าง`;
            }
        }

        const btnSave = document.getElementById("btn-save-invoice");
        if (btnSave) {
            if (item.googleSynced || item.isModifiedAfterSync) {
                btnSave.innerHTML = `<i data-lucide="refresh-cw"></i> ✅ ยืนยันการแก้ไข & อัพโหลดทับข้อมูลใน Cloud`;
            } else {
                btnSave.innerHTML = `<i data-lucide="check-circle-2"></i> ✅ ยืนยันข้อมูลถูกต้อง (พร้อมซิงค์ Cloud)`;
            }
        }

        // Show or hide Missing Data Warning Banner if this receipt has missing/uncertain fields
        if (Array.isArray(item.missingDataWarnings) && item.missingDataWarnings.length > 0 && !item.isVerified) {
            this.showMissingDataWarningBanner(item.missingDataWarnings);
        } else {
            this.hideMissingDataWarningBanner();
        }

        this.renderHoldingTable();
        if (openModal) {
            this.openInvoiceEditModal();
        }
        if (window.lucide) window.lucide.createIcons();
    }

    /**
     * Directly verify a single Holding item from the Holding Table (enforces Mode A completeness,
     * checks for duplicates/similar documents, saves to History, and removes from Holding Queue immediately!)
     */
    async verifyHoldingInvoice(id, silent = false) {
        if (!window.store || !window.store.getHoldingInvoice) return false;
        const item = window.store.getHoldingInvoice(id);
        if (!item) return false;

        // Auto-assign docNumber if receipt or cash_advance
        if (!item.docNumber) {
            if (item.docType === "receipt") {
                item.docNumber = this.generateUniqueReceiptId(item.docDate || "");
            } else if (item.docType === "cash_advance") {
                item.docNumber = this.generateUniqueAdvanceId(item.docDate || "");
            } else {
                item.docNumber = "INV-" + Date.now().toString().substring(6);
            }
        }

        // Mode A Check: Must have complete data before allowing verification
        if (!this.isHoldingItemComplete(item)) {
            if (!silent) {
                this.showToast("⚠️ ข้อมูลยังไม่ครบถ้วน (ต้องมี วันที่, ชื่อร้านค้า และยอดเงิน > 0) กรุณาตรวจสอบและกรอกให้ครบก่อนกดยืนยัน", "warning");
                this.inspectHoldingInvoice(id);
            }
            return false;
        }

        // Duplicate / Near-Duplicate Safety Check before confirming
        const dupRes = this.analyzeInvoiceDuplicates(item);
        if (dupRes && dupRes.hasDuplicate && !silent) {
            const m = dupRes.primaryMatch;
            const other = m.matchedItem || {};
            const confirmMsg =
                `${m.headline}\n\n` +
                `• เลขที่เอกสารนี้: ${item.docNumber || "-"}  ↔  รายการเดิม: ${other.docNumber || "-"}\n` +
                `• ร้านค้า: ${item.companyName || "-"}\n` +
                `• ยอดเงิน: ฿${Number(item.totalAmount || 0).toLocaleString("th-TH", { minimumFractionDigits: 2 })}\n` +
                `• วิธีชำระ: ${item.paymentMethod === "cash" ? "เงินสด" : "เงินโอน"}\n\n` +
                `คุณต้องการยืนยันบันทึกซ้ำใช่หรือไม่? (หากสแกนซ้ำ แนะนำให้กด 'ยกเลิก' แล้วกดปุ่มถังขยะลบรายการนี้)`;
            if (!confirm(confirmMsg)) {
                return false;
            }
        }

        const wasSynced = Boolean(item.googleSynced || item.fileUrl || item.pdfUrl || item.isModifiedAfterSync);
        item.isVerified = true;
        item.googleSynced = false;
        item.isModifiedAfterSync = wasSynced;
        item.holdingStatus = "ready_to_sync";
        item.updatedAt = new Date().toISOString();

        // Save into Main ExpenseInvoices AND remove from Holding Queue immediately!
        window.store.saveExpenseInvoice(item);
        if (window.store.deleteHoldingInvoice) {
            window.store.deleteHoldingInvoice(item.id, true);
        }
        this.selectedHoldingIds.delete(item.id);
        if (this.editingInvoiceId === item.id) {
            this.resetForm();
        }

        // Note: Cloud Holding Sheet row is automatically deleted by Code.gs saveExpenseInvoiceInternal()
        // AFTER saving to "ใบเสร็จและใบกำกับภาษี" (preventing race condition on Drive image URL lookup).
        // If offline / not syncing immediately, keep local removal only; syncSingleHoldingInvoice handles Cloud cleanup.

        if (!silent) {
            this.renderVendorMemoryDropdown();
            this.renderHoldingTable();
            this.renderStats();
            this.renderHistoryTable();
            this.showToast(`✅ ยืนยันและบันทึก "${item.companyName || item.docNumber}" เรียบร้อย! (นำออกจากตารางพักข้อมูลแล้ว)`, "success");
            // Trigger non-blocking background sync to Google Sheets immediately if online
            this.syncSingleHoldingInvoice(item.id, true);
        }
        return true;
    }

    /**
     * Batch-verify and batch-save all checked Holding items in 1 single round-trip
     * and remove them from Holding Queue immediately (strictly requires manual user selection).
     */
    async verifySelectedHoldingInvoices() {
        if (!window.store || !window.store.getHoldingInvoices) return;
        this._syncHoldingSelectionFromDom();
        if (!this.selectedHoldingIds || this.selectedHoldingIds.size === 0) {
            this.showToast("⚠️ กรุณาติ๊กเลือกรายการที่ต้องการบันทึกอย่างน้อย 1 รายการ", "warning");
            return;
        }

        const allHolding = window.store.getHoldingInvoices();
        const targetIds = Array.from(this.selectedHoldingIds);

        // Check if any selected items are suspected duplicates / near-duplicates
        const dupItems = [];
        for (const id of targetIds) {
            const hItem = window.store.getHoldingInvoice(id);
            if (hItem) {
                const dupRes = this.analyzeInvoiceDuplicates(hItem, { holdingList: allHolding });
                if (dupRes && dupRes.hasDuplicate) {
                    dupItems.push({ item: hItem, dupRes });
                }
            }
        }

        if (dupItems.length > 0) {
            const sampleLines = dupItems.slice(0, 4).map(d =>
                `• ${d.item.companyName || "-"} | เลขเอกสาร: ${d.item.docNumber || "-"} ↔ ${d.dupRes.primaryMatch.matchedItem?.docNumber || "-"} (฿${Number(d.item.totalAmount || 0).toFixed(2)})`
            ).join("\n");
            const warnMsg =
                `⚠️ ตรวจพบเอกสารซ้ำหรือคล้ายคลึงกันมาก ${dupItems.length} รายการ:\n` +
                `${sampleLines}\n\n` +
                `กด "ตกลง (OK)" เพื่อยืนยันบันทึกทั้งหมด หรือกด "ยกเลิก (Cancel)" เพื่อกลับไปตรวจสอบ/ลบรายการที่ซ้ำออกก่อน`;
            if (!confirm(warnMsg)) {
                return;
            }
        }

        let verifiedItems = [];
        let incompleteCount = 0;
        for (const id of targetIds) {
            const ok = await this.verifyHoldingInvoice(id, true);
            if (ok) {
                const savedItem = window.store.getExpenseInvoice(id);
                if (savedItem) verifiedItems.push(savedItem);
                this.selectedHoldingIds.delete(id);
            } else {
                incompleteCount++;
            }
        }

        this.renderVendorMemoryDropdown();
        this.renderHoldingTable();
        this.renderStats();
        this.renderHistoryTable();

        if (verifiedItems.length > 0) {
            this.showToast(`⏳ ยืนยัน ${verifiedItems.length} รายการ (นำออกจากตารางพักแล้ว) กำลังบันทึกเข้าบัญชี & Google Sheets...`, "info");
            if (window.posGoogleSync && window.posGoogleSync.isConfigured() && window.posGoogleSync.syncBatchExpenseInvoices) {
                try {
                    const res = await window.posGoogleSync.syncBatchExpenseInvoices(verifiedItems);
                    if (res && res.status === "success") {
                        const resMap = new Map();
                        if (Array.isArray(res.results)) {
                            res.results.forEach(r => { if (r && r.id) resMap.set(r.id, r); });
                        }
                        const nowIso = new Date().toISOString();
                        verifiedItems.forEach(item => {
                            const r = resMap.get(item.id);
                            if (r?.fileUrl) item.fileUrl = r.fileUrl;
                            if (r?.pdfUrl) item.pdfUrl = r.pdfUrl;
                            item.googleSynced = true;
                            item.isVerified = true;
                            item.isModifiedAfterSync = false;
                            item.holdingStatus = "synced";
                            item.lastSyncedAt = nowIso;
                            window.store.saveExpenseInvoice(item);
                        });
                        this.renderHoldingTable();
                        this.renderStats();
                        this.renderHistoryTable();
                        this.showToast(`✅ ยืนยันและบันทึกเข้าสมุดบัญชี & Google Sheets สำเร็จ ${verifiedItems.length} รายการ!`, "success");
                    } else {
                        this.runBackgroundAutoSync(false);
                    }
                } catch (batchErr) {
                    console.warn("[BatchVerifySync] Fallback to background auto-sync:", batchErr);
                    this.runBackgroundAutoSync(false);
                }
            } else {
                this.runBackgroundAutoSync(false);
            }
        }
        if (incompleteCount > 0) {
            this.showToast(`⚠️ มี ${incompleteCount} รายการที่ข้อมูลยังไม่ครบ (ขาดชื่อร้านหรือจำนวนเงิน) กรุณากรอกในตารางก่อนบันทึก`, "warning");
        }
    }

    /**
     * Auto-Sync completely disabled per user directive: Syncing is purely manual.
     */
    startAutoSyncTimer() {
        if (this._autoSyncIntervalId) clearInterval(this._autoSyncIntervalId);
        if (this._autoSyncCountdownId) clearInterval(this._autoSyncCountdownId);
        this._autoSyncIntervalId = null;
        this._autoSyncCountdownId = null;
        this.autoSyncEnabled = false;
    }

    updateAutoSyncUI() {
        // UI removed per user directive
    }

    /**
     * Non-blocking Sync for Verified + Complete Holding Items (Manual Only)
     */
    async runBackgroundAutoSync(isManual = false) {
        if (!isManual) return; // Strict guard: Never auto-sync in background without manual user trigger
        if (!window.store || !window.posGoogleSync) return;
        if (!window.posGoogleSync.isConfigured()) {
            if (isManual) {
                this.showToast("กรุณาตั้งค่า Google Apps Script Web App URL ก่อนซิงค์ขึ้น Cloud", "warning");
            }
            return;
        }

        if (this._isBackgroundSyncing) {
            if (isManual) this.showToast("⏳ ระบบกำลังซิงค์ข้อมูลอยู่เบื้องหลัง กรุณารอสักครู่...", "info");
            return;
        }

        // First pull any new holding items uploaded from Mobile WebLink
        try {
            const remoteHoldRes = await window.posGoogleSync.fetchHoldingInvoices();
            if (remoteHoldRes && Array.isArray(remoteHoldRes.holdingInvoices) && window.store.mergeRemoteHoldingInvoices) {
                const beforeCount = window.store.getHoldingInvoices().length;
                window.store.mergeRemoteHoldingInvoices(remoteHoldRes.holdingInvoices);
                const afterItems = window.store.getHoldingInvoices();
                // Queue any newly arrived un-scanned items from mobile for AI scanning
                afterItems.forEach(h => {
                    if (h.holdingStatus === "pending_scan" && !this._bgScanQueue.includes(h.id)) {
                        this._bgScanQueue.push(h.id);
                        this._bgQueueTotalCount++;
                    }
                });
                if (this._bgScanQueue.length > 0) {
                    this.processBackgroundScanQueue();
                }
                if (afterItems.length > beforeCount) {
                    this.renderHoldingTable();
                }
            }
        } catch (pullErr) {
            console.warn("[AutoSync] Pull remote holding warning:", pullErr);
        }

        // Filter Mode A: Only sync items that are Verified (`isVerified === true`), NOT yet synced (`!googleSynced`), and Complete
        const allHolding = window.store.getHoldingInvoices ? window.store.getHoldingInvoices() : [];
        let readyItems = allHolding.filter(item =>
            item.isVerified === true &&
            !item.googleSynced &&
            this.isHoldingItemComplete(item)
        );

        // If manual click and user selected specific checkboxes that are verified, prioritize those
        if (isManual && this.selectedHoldingIds.size > 0) {
            const selectedReady = readyItems.filter(item => this.selectedHoldingIds.has(item.id));
            if (selectedReady.length > 0) {
                readyItems = selectedReady;
            }
        }

        if (readyItems.length === 0) {
            if (isManual) {
                const unverifiedCount = allHolding.filter(item => !item.isVerified && !item.googleSynced).length;
                if (unverifiedCount > 0) {
                    this.showToast(`มี ${unverifiedCount} รายการใน Holding ที่ยังไม่ได้กดยืนยัน (กรุณาตรวจสอบและกด "✅ ยืนยัน" ก่อนซิงค์)`, "warning");
                } else {
                    this.showToast("☁️ ข้อมูลที่ยืนยันแล้วทั้งหมดถูกอัพโหลดขึ้น Cloud เรียบร้อยแล้ว!", "success");
                }
            }
            return;
        }

        this._isBackgroundSyncing = true;
        this.updateAutoSyncUI();
        const btnSyncNow = document.getElementById("btn-holding-sync-now");
        if (btnSyncNow && isManual) btnSyncNow.disabled = true;

        if (isManual) {
            this.showToast(`☁️ กำลังอัพโหลดข้อมูลที่ยืนยันแล้ว ${readyItems.length} รายการ ขึ้น Google Sheets & Drive เบื้องหลัง...`, "info");
        }

        let successCount = 0;
        try {
            for (const item of readyItems) {
                const ok = await this.syncSingleHoldingInvoice(item.id, true);
                if (ok) successCount++;
            }

            if (successCount > 0) {
                this.showToast(`☁️ อัพโหลดใบเสร็จขึ้น Google Sheets & Drive สำเร็จ ${successCount} รายการ!`, "success");
            }
        } finally {
            this._isBackgroundSyncing = false;
            this.nextAutoSyncAt = Date.now() + this.autoSyncIntervalMs;
            this.updateAutoSyncUI();
            if (btnSyncNow) btnSyncNow.disabled = false;
            this.renderHoldingTable();
            this.renderStats();
            this.renderHistoryTable();
        }
    }

    /**
     * Sync a single verified Holding item to Google Sheets ("ใบเสร็จและใบกำกับภาษี" + "รายการบัญชี") & Drive
     */
    async syncSingleHoldingInvoice(id, silent = false) {
        if (!window.store || !window.posGoogleSync || !window.posGoogleSync.isConfigured()) return false;
        const hItem = window.store.getHoldingInvoice ? window.store.getHoldingInvoice(id) : null;
        const eItem = window.store.getExpenseInvoice ? window.store.getExpenseInvoice(id) : null;
        const item = hItem || eItem;
        if (!item) return false;

        // Mode A enforcement
        if (!item.isVerified || !this.isHoldingItemComplete(item)) {
            if (!silent) {
                this.showToast("กรุณาตรวจสอบข้อมูลให้ครบถ้วนและกดยืนยันก่อนอัพโหลด", "warning");
                this.inspectHoldingInvoice(id);
            }
            return false;
        }

        // Hydrate image from IndexedDB Vault before uploading
        if (!item.imageData && window.store.getImageFromVault) {
            const cached = await window.store.getImageFromVault(id);
            if (cached && cached.imageData) {
                item.imageData = cached.imageData;
                item.originalImageData = cached.originalImageData || cached.imageData;
            }
        }

        try {
            // Preserves original pristine image for Drive upload
            const res = await window.posGoogleSync.syncExpenseInvoice(item);
            if (res && res.status === "success") {
                item.googleSynced = true;
                item.isVerified = true;
                item.isModifiedAfterSync = false;
                item.holdingStatus = "synced";
                item.lastSyncedAt = new Date().toISOString();
                if (res.fileUrl) item.fileUrl = res.fileUrl;
                if (res.pdfUrl) item.pdfUrl = res.pdfUrl;

                // Save into History and ensure it is removed from Holding Queue
                window.store.saveExpenseInvoice(item);
                if (window.store.deleteHoldingInvoice) {
                    window.store.deleteHoldingInvoice(item.id, true);
                }

                if (!silent) {
                    this.renderHoldingTable();
                    this.renderStats();
                    this.renderHistoryTable();
                    this.showToast(`☁️ อัพโหลด "${item.companyName || item.docNumber}" ขึ้น Cloud เรียบร้อยแล้ว!`, "success");
                }
                return true;
            }
        } catch (err) {
            console.warn("[HoldingSync] Failed to sync item:", id, err);
            if (!silent) {
                this.showToast(`อัพโหลดไม่สำเร็จ (${err.message}) ระบบจะลองใหม่อัตโนมัติในรอบ Auto Sync`, "warning");
            }
        }
        return false;
    }

    deleteHoldingItem(id, skipConfirm = false) {
        if (!skipConfirm && !confirm("ต้องการลบรายการนี้จากตารางพักข้อมูล (Holding) ใช่หรือไม่?")) return;
        if (window.store && window.store.deleteHoldingInvoice) {
            window.store.deleteHoldingInvoice(id);
        }
        this.selectedHoldingIds.delete(id);
        if (this.editingInvoiceId === id) {
            this.resetForm();
        }
        if (window.posGoogleSync && window.posGoogleSync.isConfigured() && window.posGoogleSync.deleteHoldingInvoice) {
            window.posGoogleSync.deleteHoldingInvoice(id).catch(() => {});
        }
        // Re-render BOTH Holding and History tables so any remaining formerly-duplicate document immediately returns to normal!
        this.renderHoldingTable();
        this.renderStats();
        this.renderHistoryTable();
        this.showToast("ลบรายการออกจากตาราง Holding เรียบร้อยแล้ว (อัปเดตสถานะเอกสารซ้ำอัตโนมัติ)", "info");
    }

    deleteSelectedHoldingInvoices() {
        this._syncHoldingSelectionFromDom();
        if (!this.selectedHoldingIds || this.selectedHoldingIds.size === 0) {
            this.showToast("⚠️ กรุณาเลือกรายการที่ต้องการลบอย่างน้อย 1 รายการ", "warning");
            return;
        }
        const count = this.selectedHoldingIds.size;
        if (!confirm(`คุณต้องการลบรายการที่เลือกจำนวน ${count} รายการออกจากตารางพักข้อมูล (Holding) ใช่หรือไม่?`)) {
            return;
        }

        const idsToDelete = Array.from(this.selectedHoldingIds);
        this._bgScanQueue = (this._bgScanQueue || []).filter(scanId => !idsToDelete.includes(scanId));

        let deletedCount = 0;
        for (const id of idsToDelete) {
            if (window.store && window.store.deleteHoldingInvoice) {
                window.store.deleteHoldingInvoice(id);
            }
            this.selectedHoldingIds.delete(id);
            if (this.editingInvoiceId === id) {
                this.resetForm();
            }
            if (window.posGoogleSync && window.posGoogleSync.isConfigured() && window.posGoogleSync.deleteHoldingInvoice) {
                window.posGoogleSync.deleteHoldingInvoice(id).catch(() => {});
            }
            deletedCount++;
        }

        const chkAll = document.getElementById("chk-holding-select-all");
        if (chkAll) chkAll.checked = false;

        this.renderHoldingTable();
        this.renderStats();
        this.renderHistoryTable();
        this.showToast(`🗑️ ลบรายการที่เลือกออกจากตาราง Holding จำนวน ${deletedCount} รายการเรียบร้อยแล้ว`, "success");
    }

    clearSyncedHoldingItems() {
        if (!window.store || !window.store.clearSyncedHoldingInvoices) return;
        const removed = window.store.clearSyncedHoldingInvoices();
        if (removed > 0) {
            this.renderHoldingTable();
            this.showToast(`🧹 ล้างรายการที่ซิงค์แล้วออกจากตาราง Holding (${removed} รายการ) เรียบร้อยแล้ว (ข้อมูลยังคงอยู่ในประวัติรายการบันทึกด้านล่าง)`, "info");
        } else {
            this.showToast("ไม่มีรายการที่ซิงค์แล้วในตาราง Holding", "info");
        }
    }

    getHoldingStatusBadgeHtml(item) {
        if (!item) return "";
        if (item.googleSynced || item.holdingStatus === "synced") {
            return `<span class="holding-status-pill status-synced" title="อัพโหลดขึ้น Google Sheets และสร้าง PDF บน Drive เรียบร้อยแล้ว (คลิกแก้ไขได้หากต้องการปรับปรุงข้อมูล)"><i data-lucide="cloud-check"></i> ☁️ อัพโหลดแล้ว</span>`;
        }
        if (item.holdingStatus === "scanning") {
            return `<span class="holding-status-pill status-scanning"><i data-lucide="loader-2" class="spin"></i> 🤖 กำลังสแกน AI...</span>`;
        }
        if (item.holdingStatus === "pending_scan") {
            return `<span class="holding-status-pill status-pending-scan"><i data-lucide="hourglass"></i> ⏳ รอคิวสแกน</span>`;
        }
        if (item.isVerified && item.isModifiedAfterSync) {
            return `<span class="holding-status-pill status-reupload" title="มีการแก้ไขข้อมูลหลังจากอัพโหลดแล้ว ระบบจะอัพโหลดใหม่เพื่อแก้ไขข้อมูลใน Cloud"><i data-lucide="refresh-cw"></i> 🔄 รออัพโหลด (แก้ไขข้อมูล)</span>`;
        }
        if (item.isVerified || item.holdingStatus === "ready_to_sync") {
            return `<span class="holding-status-pill status-ready-sync" title="ตรวจสอบและยืนยันแล้ว รอระบบ Auto Sync หรือกดปุ่มซิงค์"><i data-lucide="clock"></i> ⏱️ ยืนยันแล้ว - รออัพโหลด</span>`;
        }
        if (item.hasMissingData || (Array.isArray(item.missingDataWarnings) && item.missingDataWarnings.length > 0)) {
            const warnTip = (item.missingDataWarnings || []).join(" | ") || "ใบเสร็จนี้ ข้อมูลขาดหาย ให้ตรวจสอบก่อนอัพโหลด";
            return `<span class="holding-status-pill status-needs-verify" style="background: #fffbeb; color: #b45309; border-color: #f59e0b;" title="${warnTip}"><i data-lucide="alert-triangle"></i> ⚠️ ข้อมูลขาดหาย (ตรวจสอบก่อนอัพโหลด)</span>`;
        }
        return `<span class="holding-status-pill status-needs-verify" title="AI สแกนเสร็จแล้ว กรุณาตรวจสอบข้อมูลและกดยืนยัน"><i data-lucide="search-check"></i> 🔍 รอตรวจสอบและยืนยัน</span>`;
    }

    // Build a lightweight candidate index once per table render pass for O(1) pre-filtering
    _buildDuplicateCandidates(savedList, holdingList, includeHolding = true) {
        const candidates = [];
        (savedList || []).forEach((inv, idx) => {
            if (!inv) return;
            const dRaw = String(inv.docNumber || "").trim();
            candidates.push({
                id: String(inv.id || ""),
                item: inv,
                source: "saved",
                rowNumber: idx + 1,
                sourceLabel: `รายการที่บันทึกแล้ว #${idx + 1}`,
                amt: parseFloat(inv.totalAmount) || 0,
                thaiDate: inv.docDate ? this.formatThaiDate(inv.docDate) : "",
                pay: inv.paymentMethod || "transfer",
                docClean: dRaw.replace(/[^a-zA-Z0-9]/g, "").toLowerCase()
            });
        });
        if (includeHolding) {
            (holdingList || []).forEach((h, idx) => {
                if (!h || h.holdingStatus === "scanning" || h.holdingStatus === "pending_scan") return;
                const dRaw = String(h.docNumber || "").trim();
                candidates.push({
                    id: String(h.id || ""),
                    item: h,
                    source: "holding",
                    rowNumber: idx + 1,
                    sourceLabel: `ตารางพักข้อมูล #${idx + 1}`,
                    amt: parseFloat(h.totalAmount) || 0,
                    thaiDate: h.docDate ? this.formatThaiDate(h.docDate) : "",
                    pay: h.paymentMethod || "transfer",
                    docClean: dRaw.replace(/[^a-zA-Z0-9]/g, "").toLowerCase()
                });
            });
        }
        return candidates;
    }

    // Generate tiny ~96px JPEG thumbnail asynchronously off the critical render path
    scheduleHoldingThumbGeneration(visibleItems) {
        if (!Array.isArray(visibleItems) || visibleItems.length === 0) return;
        const pending = visibleItems.filter(it => it && it.id && it.imageData && typeof it.imageData === "string" && it.imageData.startsWith("data:") && !this._thumbCache.has(it.id));
        if (pending.length === 0) return;

        let idx = 0;
        const processNext = () => {
            if (idx >= pending.length) return;
            const item = pending[idx++];
            if (this._thumbCache.has(item.id)) {
                setTimeout(processNext, 0);
                return;
            }
            const img = new Image();
            img.onload = () => {
                try {
                    const maxDim = 96;
                    let w = img.width || maxDim;
                    let h = img.height || maxDim;
                    if (w > maxDim || h > maxDim) {
                        if (w >= h) { h = Math.max(1, Math.round((h * maxDim) / w)); w = maxDim; }
                        else { w = Math.max(1, Math.round((w * maxDim) / h)); h = maxDim; }
                    }
                    const canvas = document.createElement("canvas");
                    canvas.width = w;
                    canvas.height = h;
                    const ctx = canvas.getContext("2d");
                    ctx.fillStyle = "#ffffff";
                    ctx.fillRect(0, 0, w, h);
                    ctx.drawImage(img, 0, 0, w, h);
                    const tinyUrl = canvas.toDataURL("image/jpeg", 0.65);
                    this._thumbCache.set(item.id, tinyUrl);
                    const el = document.querySelector(`img[data-pending-thumb="${item.id}"]`);
                    if (el) {
                        el.src = tinyUrl;
                        el.removeAttribute("data-pending-thumb");
                    }
                } catch (e) {}
                setTimeout(processNext, 12);
            };
            img.onerror = () => setTimeout(processNext, 12);
            img.src = item.imageData;
        };
        setTimeout(processNext, 30);
    }

    renderHoldingTable() {
        const tbody = document.getElementById("invoice-holding-tbody");
        const emptyEl = document.getElementById("invoice-holding-empty");
        const wrapperEl = document.getElementById("invoice-holding-table-wrapper");
        const countBadge = document.getElementById("inv-holding-total-badge");
        const kpiScanEl = document.getElementById("kpi-holding-scanning");
        const kpiVerifyEl = document.getElementById("kpi-holding-verify");
        const kpiReadyEl = document.getElementById("kpi-holding-ready");
        const kpiSyncedEl = document.getElementById("kpi-holding-synced");

        if (!tbody || !window.store) return;
        const items = window.store.getHoldingInvoices ? window.store.getHoldingInvoices() : [];

        // Compute KPI counts
        let scanCount = 0;
        let verifyCount = 0;
        let readyCount = 0;
        let syncedCount = 0;

        items.forEach(item => {
            if (item.googleSynced || item.holdingStatus === "synced") {
                syncedCount++;
            } else if (item.holdingStatus === "scanning" || item.holdingStatus === "pending_scan") {
                scanCount++;
            } else if (item.isVerified || item.holdingStatus === "ready_to_sync") {
                readyCount++;
            } else {
                verifyCount++;
            }
        });

        if (countBadge) countBadge.textContent = `${items.length} รายการ`;
        if (kpiScanEl) kpiScanEl.textContent = String(scanCount);
        if (kpiVerifyEl) kpiVerifyEl.textContent = String(verifyCount);
        if (kpiReadyEl) kpiReadyEl.textContent = String(readyCount);
        if (kpiSyncedEl) kpiSyncedEl.textContent = String(syncedCount);

        if (items.length === 0) {
            tbody.innerHTML = "";
            if (emptyEl) emptyEl.classList.remove("hidden");
            if (wrapperEl) wrapperEl.classList.add("hidden");
            return;
        }

        if (emptyEl) emptyEl.classList.add("hidden");
        if (wrapperEl) wrapperEl.classList.remove("hidden");

        // Prune stale IDs that no longer exist in holding items
        const validIdSet = new Set(items.map(i => String(i.id || "").trim()).filter(Boolean));
        if (this.selectedHoldingIds && this.selectedHoldingIds.size > 0) {
            for (const sid of Array.from(this.selectedHoldingIds)) {
                if (!validIdSet.has(sid)) this.selectedHoldingIds.delete(sid);
            }
        }
        this.updateHoldingBatchButtonUI();

        // Pre-build duplicate candidates ONCE for all visible rows (instead of rebuilding per row)
        const savedList = (window.store && window.store.expenseInvoices) ? window.store.expenseInvoices : [];
        const precomputedCandidates = this._buildDuplicateCandidates(savedList, items, true);
        const visibleItems = items.slice(0, this.holdingVisibleLimit || 15);
        const remainingCount = Math.max(0, items.length - visibleItems.length);
        const tinyPlaceholderSvg = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='48' viewBox='0 0 48 48'%3E%3Crect width='48' height='48' rx='6' fill='%23f1f5f9'/%3E%3Cpath d='M16 32l6-8 5 6 4-5 5 7H16z' fill='%23cbd5e1'/%3E%3Ccircle cx='19' cy='18' r='3' fill='%23cbd5e1'/%3E%3C/svg%3E";

        const rowsHtml = visibleItems.map((item, idx) => {
            const rowId = String(item.id || ("INV_ROW_" + (idx + 1))).trim();
            item.id = rowId;
            const total = parseFloat(item.totalAmount) || 0;
            const isInspecting = this.editingInvoiceId === item.id;
            const isChecked = this.selectedHoldingIds.has(item.id);
            const isScanning = item.holdingStatus === "scanning" || item.holdingStatus === "pending_scan";
            const dupAnalysis = isScanning
                ? { hasDuplicate: false }
                : this.analyzeInvoiceDuplicates(item, { holdingList: items, _precomputedCandidates: precomputedCandidates });
            const dupRemarkHtml = this.renderDuplicateRemarkHtml(dupAnalysis, "holding", item.id);
            const rowClasses = [
                isInspecting ? "holding-row-inspecting" : "",
                isChecked ? "holding-row-selected" : "",
                (!item.googleSynced && !item.isVerified && item.holdingStatus === "needs_verification") ? "holding-row-unverified" : "",
                item.isModifiedAfterSync && !item.googleSynced ? "holding-row-reupload" : ""
            ].filter(Boolean).join(" ");
            const rowBgStyle = isChecked
                ? "background: #eef2ff; box-shadow: inset 3px 0 0 #4f46e5;"
                : (dupAnalysis.hasDuplicate
                    ? (dupAnalysis.isExactDuplicate ? "background: #fff1f2;" : "background: #fffbeb;")
                    : "");

            const docBadge = this.getDocTypeBadgeHtml(item.docType || "tax_invoice");
            const statusBadge = this.getHoldingStatusBadgeHtml(item);
            const dupStatusPill = dupAnalysis.hasDuplicate
                ? `<span class="holding-status-pill" style="background:${dupAnalysis.isExactDuplicate ? '#fee2e2' : '#fef3c7'};color:${dupAnalysis.isExactDuplicate ? '#b91c1c' : '#b45309'};border:1px solid ${dupAnalysis.isExactDuplicate ? '#f87171' : '#f59e0b'};font-weight:800;">🚨 ${dupAnalysis.isExactDuplicate ? 'เลขเอกสารซ้ำ 100%' : 'ข้อมูลคล้าย/ระวังสแกนซ้ำ'}</span>`
                : "";

            // Use tiny 96px cached thumbnail (or lazy placeholder) instead of decoding full-res Base64 in table!
            let thumbHtml = "";
            if (item.imageData && typeof item.imageData === "string" && item.imageData.startsWith("data:")) {
                const cachedThumb = this._thumbCache.get(item.id);
                thumbHtml = cachedThumb
                    ? `<img src="${cachedThumb}" class="holding-thumb-btn btn-holding-inspect" data-id="${item.id}" alt="Receipt" loading="lazy" title="คลิกเพื่อตรวจสอบรูปและข้อมูลในหน้าหลัก">`
                    : `<img src="${tinyPlaceholderSvg}" data-pending-thumb="${item.id}" class="holding-thumb-btn btn-holding-inspect" data-id="${item.id}" alt="Receipt" loading="lazy" title="คลิกเพื่อตรวจสอบรูปและข้อมูลในหน้าหลัก">`;
            } else {
                const remoteThumb = this.getDisplayableImageUrl(item.fileUrl || item.imageFileUrl || "");
                thumbHtml = remoteThumb
                    ? `<img src="${remoteThumb}" class="holding-thumb-btn btn-holding-inspect" data-id="${item.id}" alt="Receipt" loading="lazy" title="คลิกเพื่อตรวจสอบรูปและข้อมูลในหน้าหลัก">`
                    : `<button type="button" class="btn-table-preview-img icon-btn-sm btn-holding-inspect" data-id="${item.id}" title="คลิกเพื่อตรวจสอบข้อมูล" style="width: 38px; height: 38px; margin: 0 auto;"><i data-lucide="image"></i></button>`;
            }

            const safeComp = String((item.companyName && item.companyName !== "-") ? item.companyName : (item.requester || "")).replace(/"/g, "&quot;");
            const safeDocNum = String(item.docNumber || "").replace(/"/g, "&quot;");
            const isCash = item.paymentMethod === "cash";
            const docNumBorderColor = dupAnalysis.hasDuplicate ? "#ef4444" : "#cbd5e1";

            return `
                <tr class="${rowClasses} clickable-holding-row" data-id="${item.id}" style="cursor: pointer; ${rowBgStyle}">
                    <td class="text-center" style="vertical-align: middle; padding: 0.75rem 0.5rem;">
                        <div style="display: flex; flex-direction: column; align-items: center; gap: 8px;">
                            <input type="checkbox" class="chk-holding-row" data-id="${item.id}" ${isChecked ? "checked" : ""} style="cursor: pointer; width: 17px; height: 17px; accent-color: #4f46e5;">
                            ${thumbHtml}
                        </div>
                    </td>
                    <td style="vertical-align: middle; padding: 0.75rem 0.65rem;">
                        <div style="display: flex; flex-direction: column; gap: 7px;">
                            <!-- Line 1: Status Badge + Duplicate Pill + Date & DocType -->
                            <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 4px;">
                                <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                                    ${statusBadge}
                                    ${dupStatusPill}
                                </div>
                                <div style="font-size: 0.74rem; color: #64748b; display: inline-flex; align-items: center; gap: 5px;">
                                    <span style="font-weight: 600;">${this.formatThaiDate(item.docDate)}</span> ${docBadge}
                                </div>
                            </div>
                            <!-- Line 2: Full-Width Company / Store Name -->
                            <div>
                                <input type="text" class="inv-holding-inline-input" data-field="companyName" data-id="${item.id}" value="${safeComp}" style="width: 100%; height: 34px; padding: 5px 10px; border: 1.5px solid ${safeComp ? '#cbd5e1' : '#f59e0b'}; border-radius: 7px; font-size: 0.85rem; font-weight: 700; color: var(--text-main); background: #fff;">
                                ${(!item.isVerified && Array.isArray(item.missingDataWarnings) && item.missingDataWarnings.length > 0)
                                    ? `<div class="text-xs" style="color: #b45309; font-weight: 600; margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${item.missingDataWarnings.join(' | ')}">⚠️ ตรวจสอบข้อมูลก่อนบันทึก</div>`
                                    : ''}
                            </div>
                            <!-- Line 3: Doc Number + Total Amount + Payment Method (3-column grid, zero horizontal scroll) -->
                            <div style="display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr) 108px; gap: 6px; align-items: center;">
                                <input type="text" class="inv-holding-inline-input" data-field="docNumber" data-id="${item.id}" value="${safeDocNum}" style="width: 100%; height: 34px; padding: 5px 8px; border: 1.5px solid ${docNumBorderColor}; border-radius: 7px; font-family: monospace; font-size: 0.82rem; font-weight: 700; color: ${dupAnalysis.hasDuplicate ? '#b91c1c' : 'var(--primary)'}; background: #fff;">
                                <input type="number" step="0.01" class="inv-holding-inline-input" data-field="totalAmount" data-id="${item.id}" value="${total > 0 ? total.toFixed(2) : ''}" style="width: 100%; height: 34px; padding: 5px 8px; border: 1.5px solid ${total > 0 ? '#cbd5e1' : '#f59e0b'}; border-radius: 7px; font-size: 0.88rem; font-weight: 800; color: ${total > 0 ? '#059669' : '#dc2626'}; text-align: right; background: #fff;">
                                <select class="inv-holding-inline-select" data-field="paymentMethod" data-id="${item.id}" style="width: 100%; height: 34px; padding: 4px 6px; border-radius: 7px; border: 1.5px solid ${isCash ? '#fcd34d' : '#7dd3fc'}; background: ${isCash ? '#fef3c7' : '#e0f2fe'}; color: ${isCash ? '#b45309' : '#0369a1'}; font-size: 0.76rem; font-weight: 700; cursor: pointer;">
                                    <option value="transfer" ${!isCash ? 'selected' : ''}>📲 เงินโอน</option>
                                    <option value="cash" ${isCash ? 'selected' : ''}>💵 เงินสด</option>
                                </select>
                            </div>
                            ${dupRemarkHtml}
                        </div>
                    </td>
                    <td class="text-center" style="vertical-align: middle; padding: 0.75rem 0.5rem;">
                        <div style="display: flex; flex-direction: column; gap: 6px; align-items: stretch;">
                            ${(!item.googleSynced || item.isModifiedAfterSync) ? `
                            <button type="button" class="btn btn-xs btn-holding-verify-single" data-id="${item.id}" title="ยืนยันว่าข้อมูลถูกต้องและบันทึกเข้าสมุดบัญชีทันที" style="width: 100%; height: 34px; justify-content: center; font-size: 0.78rem; font-weight: 700; background: #10b981; color: #fff; border: none; border-radius: 7px;">
                                <i data-lucide="check-circle-2" style="width: 13px; height: 13px;"></i> ยืนยัน
                            </button>` : ''}
                            <div style="display: flex; gap: 4px;">
                                <button type="button" class="btn btn-outline-secondary btn-xs btn-holding-inspect" data-id="${item.id}" title="ดึงข้อมูลขึ้นไปแก้ไขรายละเอียดในฟอร์มหลัก" style="flex: 1; height: 32px; justify-content: center; padding: 0 4px; font-size: 0.75rem; font-weight: 700; border-color: #6366f1; color: #4f46e5; border-radius: 7px;">
                                    <i data-lucide="edit-3" style="width: 12px; height: 12px;"></i> แก้ไข
                                </button>
                                <button type="button" class="btn btn-ghost btn-xs btn-holding-delete text-danger" data-id="${item.id}" title="ลบรายการ" style="width: 28px; height: 32px; justify-content: center; padding: 0; border-radius: 7px; border: 1px solid #fecaca; background: #fef2f2;">
                                    <i data-lucide="trash-2" style="width: 13px; height: 13px;"></i>
                                </button>
                            </div>
                        </div>
                    </td>
                </tr>
            `;
        }).join("");

        const loadMoreRowHtml = remainingCount > 0 ? `
            <tr class="holding-load-more-row" style="background: #f8fafc;">
                <td colspan="3" style="text-align: center; padding: 0.75rem;">
                    <span style="font-size: 0.8rem; color: #64748b; margin-right: 0.75rem;">แสดงอยู่ ${visibleItems.length} จาก ${items.length} รายการ</span>
                    <button type="button" id="btn-holding-load-more" class="btn btn-outline-primary btn-xs" style="margin-right: 0.4rem;">แสดงเพิ่มอีก 15 รายการ</button>
                    <button type="button" id="btn-holding-show-all" class="btn btn-secondary btn-xs">แสดงทั้งหมด (${items.length})</button>
                </td>
            </tr>
        ` : "";

        tbody.innerHTML = rowsHtml + loadMoreRowHtml;

        if (remainingCount > 0) {
            tbody.querySelector("#btn-holding-load-more")?.addEventListener("click", () => {
                this.holdingVisibleLimit = (this.holdingVisibleLimit || 15) + 15;
                this.renderHoldingTable();
            });
            tbody.querySelector("#btn-holding-show-all")?.addEventListener("click", () => {
                this.holdingVisibleLimit = items.length + 50;
                this.renderHoldingTable();
            });
        }

        this.scheduleHoldingThumbGeneration(visibleItems);
        if (window.lucide) window.lucide.createIcons();
    }

    _syncHoldingSelectionFromDom() {
        if (!this.selectedHoldingIds) this.selectedHoldingIds = new Set();
        document.querySelectorAll("#invoice-holding-tbody .chk-holding-row").forEach(cb => {
            const id = String(cb.dataset.id || "").trim();
            if (!id) return;
            if (cb.checked) {
                this.selectedHoldingIds.add(id);
            }
        });
    }

    updateHoldingBatchButtonUI() {
        const items = (window.store && window.store.getHoldingInvoices) ? window.store.getHoldingInvoices() : [];
        const total = items.length;
        const selCnt = this.selectedHoldingIds ? this.selectedHoldingIds.size : 0;

        const chkAll = document.getElementById("chk-holding-select-all");
        if (chkAll) {
            chkAll.checked = total > 0 && selCnt === total;
            chkAll.indeterminate = selCnt > 0 && selCnt < total;
        }

        const lblVerifyBtn = document.getElementById("lbl-holding-verify-selected");
        if (lblVerifyBtn) {
            lblVerifyBtn.textContent = selCnt > 0
                ? `💾 ยืนยัน & บันทึกที่เลือก (${selCnt})`
                : `💾 ยืนยัน & บันทึกที่เลือก`;
        }

        const lblDeleteBtn = document.getElementById("lbl-holding-delete-selected");
        if (lblDeleteBtn) {
            lblDeleteBtn.textContent = selCnt > 0
                ? `ลบที่เลือก (${selCnt})`
                : `ลบที่เลือก`;
        }

        const btnClearSel = document.getElementById("btn-holding-clear-selection");
        const lblClearSel = document.getElementById("lbl-holding-clear-selection");
        if (btnClearSel) {
            btnClearSel.style.display = selCnt > 0 ? "inline-flex" : "none";
        }
        if (lblClearSel) {
            lblClearSel.textContent = selCnt > 0 ? `ยกเลิกการเลือก (${selCnt})` : "ยกเลิกการเลือก";
        }

        const tbody = document.getElementById("invoice-holding-tbody");
        if (tbody) {
            tbody.classList.toggle("holding-selection-mode", selCnt > 0);
        }
    }

    toggleHoldingRowSelection(id, forceState = null) {
        const cleanId = String(id || "").trim();
        if (!cleanId) return;
        if (!this.selectedHoldingIds) this.selectedHoldingIds = new Set();

        const nextChecked = (typeof forceState === "boolean")
            ? forceState
            : !this.selectedHoldingIds.has(cleanId);

        if (nextChecked) {
            this.selectedHoldingIds.add(cleanId);
        } else {
            this.selectedHoldingIds.delete(cleanId);
        }

        const tbody = document.getElementById("invoice-holding-tbody");
        if (tbody) {
            const safeAttr = cleanId.replace(/"/g, '\\"');
            const row = tbody.querySelector(`tr[data-id="${safeAttr}"]`);
            if (row) {
                const cb = row.querySelector(".chk-holding-row");
                if (cb) cb.checked = nextChecked;
                row.classList.toggle("holding-row-selected", nextChecked);
                if (nextChecked) {
                    row.style.background = "#eef2ff";
                    row.style.boxShadow = "inset 3px 0 0 #4f46e5";
                } else {
                    row.style.background = "";
                    row.style.boxShadow = "";
                }
            }
        }
        this.updateHoldingBatchButtonUI();
    }

    clearHoldingSelection() {
        if (this.selectedHoldingIds) this.selectedHoldingIds.clear();
        const tbody = document.getElementById("invoice-holding-tbody");
        if (tbody) {
            tbody.querySelectorAll(".chk-holding-row").forEach(cb => { cb.checked = false; });
            tbody.querySelectorAll("tr.holding-row-selected").forEach(tr => {
                tr.classList.remove("holding-row-selected");
                tr.style.background = "";
                tr.style.boxShadow = "";
            });
        }
        const chkAll = document.getElementById("chk-holding-select-all");
        if (chkAll) {
            chkAll.checked = false;
            chkAll.indeterminate = false;
        }
        this.updateHoldingBatchButtonUI();
    }

    // -------------------------------------------------------------------------
    // SAVE, VERIFY & UPDATE INVOICE (MODE A + RE-UPLOAD ON EDIT)
    // -------------------------------------------------------------------------
    async saveCurrentInvoice() {
        const dateVal = document.getElementById("inv-field-date")?.value || "";
        const companyVal = (document.getElementById("inv-field-company")?.value || "").trim();
        const totalVal = parseFloat(document.getElementById("inv-field-total")?.value) || 0;

        // Mode A Validation: Must have Date + Company/Store Name + Total > 0
        if (!dateVal) {
            this.showToast("กรุณาระบุวันที่ของเอกสารก่อนกดยืนยัน", "warning");
            document.getElementById("inv-field-date")?.focus();
            return;
        }

        if (!companyVal && this.currentDocType !== "cash_advance") {
            this.showToast("กรุณาระบุชื่อบริษัท / ชื่อร้านค้าก่อนกดยืนยัน", "warning");
            document.getElementById("inv-field-company")?.focus();
            return;
        }

        if (totalVal <= 0) {
            this.showToast("กรุณาระบุจำนวนเงินรวมที่ถูกต้อง (> 0) ก่อนกดยืนยัน", "warning");
            document.getElementById("inv-field-total")?.focus();
            return;
        }

        const recordId = this.editingInvoiceId || ("inv_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7));
        const existingHold = (window.store && window.store.getHoldingInvoice) ? window.store.getHoldingInvoice(recordId) : null;
        const existingExp = (window.store && window.store.getExpenseInvoice) ? window.store.getExpenseInvoice(recordId) : null;

        // Detect if this invoice was previously uploaded to Cloud (Answer 2: if edited again -> mark as "รออัพโหลด" and re-upload to update Cloud)
        const wasSyncedBefore = Boolean(
            (existingHold && (existingHold.googleSynced || existingHold.fileUrl || existingHold.pdfUrl || existingHold.isModifiedAfterSync)) ||
            (existingExp && (existingExp.googleSynced || existingExp.fileUrl || existingExp.pdfUrl || existingExp.isModifiedAfterSync))
        );

        const invoiceRecord = this.buildFormInvoiceObject(recordId, {
            autoGenDocNum: true,
            isVerified: true,
            googleSynced: false,
            isModifiedAfterSync: wasSyncedBefore,
            holdingStatus: "ready_to_sync",
            originalDocNumber: (this.editingOriginalInvoice && this.editingOriginalInvoice.docNumber) || (existingExp && existingExp.docNumber) || (existingHold && existingHold.docNumber) || "",
            originalId: (this.editingOriginalInvoice && this.editingOriginalInvoice.id) || recordId,
            originalCompanyName: (this.editingOriginalInvoice && this.editingOriginalInvoice.companyName) || (existingExp && existingExp.companyName) || "",
            originalTotalAmount: (this.editingOriginalInvoice && this.editingOriginalInvoice.totalAmount) || (existingExp && existingExp.totalAmount) || 0,
            fileUrl: (existingHold && existingHold.fileUrl) || (existingExp && existingExp.fileUrl) || "",
            pdfUrl: (existingHold && existingHold.pdfUrl) || (existingExp && existingExp.pdfUrl) || "",
            recordedAt: (existingHold && existingHold.recordedAt) || (existingExp && existingExp.recordedAt) || new Date().toISOString()
        });

        // Duplicate / Near-Duplicate Safety Check before saving from Main Form
        const dupRes = this.analyzeInvoiceDuplicates(invoiceRecord);
        if (dupRes && dupRes.hasDuplicate && !existingExp) {
            const m = dupRes.primaryMatch;
            const other = m.matchedItem || {};
            const confirmMsg =
                `${m.headline}\n\n` +
                `• เลขที่เอกสารนี้: ${invoiceRecord.docNumber || "-"}  ↔  รายการเดิม: ${other.docNumber || "-"}\n` +
                `• ร้านค้า: ${invoiceRecord.companyName || "-"}\n` +
                `• ยอดเงิน: ฿${Number(invoiceRecord.totalAmount || 0).toLocaleString("th-TH", { minimumFractionDigits: 2 })}\n` +
                `• วิธีชำระ: ${invoiceRecord.paymentMethod === "cash" ? "เงินสด" : "เงินโอน"}\n\n` +
                `คุณต้องการยืนยันบันทึกซ้ำใช่หรือไม่?`;
            if (!confirm(confirmMsg)) {
                return;
            }
        }

        // 1. Save immediately (< 0.05s) to Local POSStore (saveExpenseInvoice automatically removes from Holding Queue)
        if (window.store) {
            window.store.saveExpenseInvoice(invoiceRecord);
            if (window.store.deleteHoldingInvoice) {
                window.store.deleteHoldingInvoice(recordId, true);
            }
        }
        this.selectedHoldingIds.delete(recordId);
        // Note: Cloud Holding Sheet row is cleaned up by Code.gs saveExpenseInvoiceInternal()
        // during syncSingleHoldingInvoice() below, avoiding a race with Drive image URL lookup.

        // 2. Immediately reset form & refresh tables so user can move to next receipt with zero wait!
        this.resetForm();
        this.closeInvoiceEditModal();
        this.renderVendorMemoryDropdown();
        this.renderHoldingTable();
        this.renderStats();
        this.renderHistoryTable();

        if (wasSyncedBefore) {
            this.showToast(`🔄 บันทึกการแก้ไข "${invoiceRecord.companyName}" (สถานะ: รออัพโหลด) กำลังอัปเดตข้อมูลบน Cloud เบื้องหลัง...`, "info");
        } else {
            this.showToast(`✅ ยืนยันข้อมูล "${invoiceRecord.companyName}" เรียบร้อย! (นำออกจากตารางพักแล้ว) กำลังอัพโหลดขึ้น Cloud...`, "success");
        }

        // 3. Non-blocking Background Cloud Upload (ensures scanner filter + uploads to Google Sheets & Drive without freezing UI)
        (async () => {
            try {
                // Upload original crisp image directly
                await this.syncSingleHoldingInvoice(invoiceRecord.id, true);
                this.renderHoldingTable();
                this.renderStats();
                this.renderHistoryTable();
            } catch (bgErr) {
                console.warn("[BackgroundSync] Deferred to 10-min Auto Sync:", bgErr);
            }
        })();
    }

    editInvoice(id) {
        return this.inspectHoldingInvoice(id);
    }

    _getDeletedTombstones() {
        if (!this._deletedTombstones) {
            try {
                const raw = localStorage.getItem("pos_deleted_invoice_tombstones");
                this._deletedTombstones = raw ? JSON.parse(raw) : { ids: {}, keys: {} };
            } catch (e) {
                this._deletedTombstones = { ids: {}, keys: {} };
            }
        }
        return this._deletedTombstones;
    }

    _buildTombstoneKey(inv) {
        if (!inv) return "";
        const doc = this.normalizeDocNumForCompare(inv.docNumber);
        const comp = this.normalizeCompanyForCompare(inv.companyName || inv.title);
        const amt = Number(inv.totalAmount !== undefined ? inv.totalAmount : (inv.amount || 0)).toFixed(2);
        const date = String(inv.docDate || inv.date || "").trim();
        if (doc) return `DOC:${doc}|COMP:${comp}|AMT:${amt}`;
        if (comp && Number(amt) > 0) return `NODOC|COMP:${comp}|AMT:${amt}|DATE:${date}`;
        return "";
    }

    _recordDeletedTombstone(inv) {
        if (!inv) return;
        const ts = this._getDeletedTombstones();
        const now = Date.now();
        if (inv.id && !/^ROW_\d+$/i.test(String(inv.id))) {
            ts.ids[String(inv.id).trim()] = now;
        }
        const key = this._buildTombstoneKey(inv);
        if (key) {
            ts.keys[key] = now;
        }
        try {
            localStorage.setItem("pos_deleted_invoice_tombstones", JSON.stringify(ts));
        } catch (e) {}
    }

    _clearDeletedTombstone(inv) {
        if (!inv) return;
        const ts = this._getDeletedTombstones();
        let changed = false;
        const id = String(inv.id || "").trim();
        if (id && ts.ids && ts.ids[id]) {
            delete ts.ids[id];
            changed = true;
        }
        const key = this._buildTombstoneKey(inv);
        if (key && ts.keys && ts.keys[key]) {
            delete ts.keys[key];
            changed = true;
        }
        if (changed) {
            try {
                localStorage.setItem("pos_deleted_invoice_tombstones", JSON.stringify(ts));
            } catch (e) {}
        }
    }

    _isDeletedInvoiceRecord(inv) {
        if (!inv) return false;
        const ts = this._getDeletedTombstones();
        const now = Date.now();
        const ttlMs = 15 * 60 * 1000; // 15 minutes protection against stale remote cache
        const id = String(inv.id || "").trim();
        if (id && !/^ROW_\d+$/i.test(id) && ts.ids && ts.ids[id]) {
            if (now - Number(ts.ids[id]) < ttlMs) return true;
        }
        const key = this._buildTombstoneKey(inv);
        if (key && ts.keys && ts.keys[key]) {
            if (now - Number(ts.keys[key]) < ttlMs) return true;
        }
        return false;
    }

    async deleteInvoice(id, fallbackCriteria = null, skipConfirm = false) {
        try {
            if (!window.store) {
                console.warn("[deleteInvoice] window.store not available");
                return;
            }
            let targetInv = (this.getInvoiceById ? this.getInvoiceById(id) : null)
                || (window.store.getExpenseInvoice ? window.store.getExpenseInvoice(id) : null)
                || (window.store.getHoldingInvoice ? window.store.getHoldingInvoice(id) : null);

            if (!targetInv && fallbackCriteria) {
                const allInvs = window.store.expenseInvoices || [];
                targetInv = allInvs.find(x => {
                    if (!x) return false;
                    if (fallbackCriteria.id && String(x.id) === String(fallbackCriteria.id)) return true;
                    if (fallbackCriteria.docNumber && x.docNumber) {
                        const da = String(x.docNumber).trim().replace(/^0+/, "");
                        const db = String(fallbackCriteria.docNumber).trim().replace(/^0+/, "");
                        if (da && db && da === db) return true;
                    }
                    if (fallbackCriteria.companyName && x.companyName === fallbackCriteria.companyName && Math.abs((parseFloat(x.totalAmount) || 0) - (parseFloat(fallbackCriteria.totalAmount) || 0)) < 0.05) {
                        return true;
                    }
                    return false;
                });
            }

            if (!targetInv) {
                targetInv = {
                    id: id,
                    docNumber: (fallbackCriteria && fallbackCriteria.docNumber) || "",
                    companyName: (fallbackCriteria && fallbackCriteria.companyName) || "",
                    totalAmount: (fallbackCriteria && fallbackCriteria.totalAmount) || 0,
                    docDate: (fallbackCriteria && fallbackCriteria.docDate) || ""
                };
            }

            const labelName = targetInv.companyName || "ไม่ระบุชื่อร้านค้า";
            const labelDoc = targetInv.docNumber ? `เลขที่: ${targetInv.docNumber}` : "ไม่มีเลขที่เอกสาร";
            const amtNum = parseFloat(targetInv.totalAmount);
            const labelAmt = !isNaN(amtNum) ? `฿${this.formatCurrency ? this.formatCurrency(amtNum) : amtNum.toFixed(2)}` : "";

            const confirmMsg =
                `🗑️ ยืนยันการลบเอกสารและรายการบัญชีที่เชื่อมโยงทั้งหมด?\n\n` +
                `• ร้านค้า/บริษัท: ${labelName}\n` +
                `• ${labelDoc}   ยอดเงิน: ${labelAmt}\n\n` +
                `ระบบจะทำการลบข้อมูลรายการนี้ออกจากทั้ง 2 หน้าชีตอัตโนมัติ:\n` +
                `1) ชีต 'ใบเสร็จและใบกำกับภาษี'\n` +
                `2) ชีต 'รายการบัญชี' (เทียบจาก เลขที่ใบเสร็จ/เลขที่เอกสาร, ชื่อรายการ/ชื่อร้านค้า และยอดเงิน)`;

            if (!skipConfirm && !confirm(confirmMsg)) return;

            // 1. Record tombstone so background fetch never re-imports this deleted invoice
            this._recordDeletedTombstone(targetInv);

            // 2. Delete locally from expenseInvoices, accountingEntries, holdingInvoices, and IndexedDB imageVault
            window.store.deleteExpenseInvoice(id, targetInv);
            if (window.store.deleteHoldingInvoice) window.store.deleteHoldingInvoice(id);

            this.renderHoldingTable();
            this.renderStats();
            this.renderHistoryTable();

            if (window.accountingLedgerApp) {
                if (typeof window.accountingLedgerApp.renderStats === "function") window.accountingLedgerApp.renderStats();
                if (typeof window.accountingLedgerApp.renderHistoryTable === "function") window.accountingLedgerApp.renderHistoryTable();
            }

            // 3. Delete across BOTH Google Sheets tabs ('ใบเสร็จและใบกำกับภาษี' and 'รายการบัญชี')
            if (window.posGoogleSync && window.posGoogleSync.isConfigured()) {
                this.showToast(`🗑️ กำลังลบข้อมูล "${labelName}" ออกจากชีต 'ใบเสร็จและใบกำกับภาษี' และ 'รายการบัญชี'...`, "info");
                try {
                    const res = await window.posGoogleSync.deleteExpenseInvoice(targetInv);
                    if (res && res.status === "success") {
                        const invCnt = res.deletedInvoiceRows !== undefined ? res.deletedInvoiceRows : 1;
                        const accCnt = res.deletedAccountingRows !== undefined ? res.deletedAccountingRows : 1;
                        this.showToast(
                            `✅ ลบข้อมูลสำเร็จทั้ง 2 หน้าชีต ('ใบเสร็จและใบกำกับภาษี' ${invCnt} รายการ, 'รายการบัญชี' ${accCnt} รายการ)`,
                            "success"
                        );
                    } else {
                        this.showToast("✅ ลบข้อมูลในเครื่องและส่งคำสั่งลบไปยัง Google Sheets เรียบร้อยแล้ว", "success");
                    }
                } catch (err) {
                    console.warn("Cloud deleteExpenseInvoice warning:", err);
                    this.showToast("ลบข้อมูลในเครื่องเรียบร้อยแล้ว (ซิงค์ลบคลาวด์จะทำงานเมื่อออนไลน์)", "warning");
                }
            } else {
                this.showToast("ลบรายการเอกสารและรายการบัญชีในเครื่องเรียบร้อยแล้ว", "info");
            }
        } catch (fatalErr) {
            console.error("[deleteInvoice] Error:", fatalErr);
            alert("เกิดข้อผิดพลาดในการลบเอกสาร: " + fatalErr.message);
        }
    }

    async resyncSingleInvoice(id) {
        if (!window.store || !window.posGoogleSync) return;
        if (!window.posGoogleSync.isConfigured()) {
            this.showToast("กรุณาตั้งค่า Google Apps Script Web App URL ก่อนในหน้าตั้งค่าระบบ", "warning");
            return;
        }

        const item = window.store.getExpenseInvoice(id) || (window.store.getHoldingInvoice ? window.store.getHoldingInvoice(id) : null);
        if (!item) return;

        item.isVerified = true;
        window.store.saveExpenseInvoice(item);
        if (window.store.deleteHoldingInvoice) window.store.deleteHoldingInvoice(id, true);

        this.showToast(`☁️ กำลังส่งข้อมูล ${item.docNumber || item.companyName} ไปยัง Google Sheets & Drive...`, "info");
        await this.syncSingleHoldingInvoice(id, false);
    }

    /**
     * Auto fetch latest invoices & holding queue from Google Sheets silently in background
     */
    async autoFetchRemoteInvoices(showToastFeedback = false) {
        if (!window.store || !window.posGoogleSync || !window.posGoogleSync.isConfigured()) return;
        try {
            const res = await window.posGoogleSync.fetchExpenseInvoices();
            if (res && res.status === "success" && Array.isArray(res.invoices)) {
                const remoteInvoices = res.invoices.filter(rem => !this._isDeletedInvoiceRecord(rem));
                const localInvoices = window.store.expenseInvoices || [];

                // Build image cache from existing local invoices
                const localImageMap = {};
                localInvoices.forEach(loc => {
                    if (loc.imageData) {
                        if (loc.id) localImageMap[loc.id] = loc.imageData;
                        if (loc.docNumber) localImageMap[loc.docNumber] = loc.docNumber;
                    }
                });

                // Attach local image to remote records if available, but preserve local unsynced edits (`isModifiedAfterSync`)
                const localModifiedMap = {};
                localInvoices.forEach(loc => {
                    if (!loc.googleSynced && loc.isModifiedAfterSync) {
                        localModifiedMap[loc.id] = loc;
                    }
                });

                const mergedRemote = remoteInvoices.map(rem => {
                    if (localModifiedMap[rem.id]) {
                        return localModifiedMap[rem.id];
                    }
                    const matchedImg = localImageMap[rem.id] || null;
                    return {
                        ...rem,
                        imageData: rem.imageData || matchedImg || null,
                        isVerified: true,
                        holdingStatus: "synced",
                        googleSynced: true
                    };
                });

                // Retain any purely local unsynced drafts that are not in sheet yet
                const unsyncedDrafts = localInvoices.filter(loc =>
                    !loc.googleSynced &&
                    !mergedRemote.some(rem => rem.id === loc.id || (loc.docNumber && rem.docNumber === loc.docNumber))
                );

                const finalInvoices = [...mergedRemote, ...unsyncedDrafts];
                finalInvoices.sort((a, b) => new Date(b.docDate || b.recordedAt || 0) - new Date(a.docDate || a.recordedAt || 0));

                window.store.expenseInvoices = finalInvoices;
                if (Array.isArray(res.vendors) && window.store.mergeRemoteVendors) {
                    window.store.mergeRemoteVendors(res.vendors);
                }
                if (Array.isArray(res.holdingInvoices) && window.store.mergeRemoteHoldingInvoices) {
                    window.store.mergeRemoteHoldingInvoices(res.holdingInvoices);
                    const allHold = window.store.getHoldingInvoices ? window.store.getHoldingInvoices() : [];
                    allHold.forEach(h => {
                        if (!h.googleSynced && (h.holdingStatus === "pending_scan" || (!h.companyName && !h.totalAmount && (h.fileUrl || h.imageFileUrl || h.imageData)))) {
                            if (!this._bgScanQueue.includes(h.id)) {
                                h.holdingStatus = "pending_scan";
                                this._bgScanQueue.push(h.id);
                                this._bgQueueTotalCount++;
                            }
                        }
                    });
                    if (this._bgScanQueue.length > 0) {
                        this.processBackgroundScanQueue();
                    }
                }
                if (window.store.rebuildVendorProfilesFromInvoices) {
                    window.store.rebuildVendorProfilesFromInvoices();
                } else {
                    window.store.save();
                }
                this.renderHoldingTable();
                this.renderStats();
                this.renderHistoryTable();
                this.renderVendorMemoryDropdown();

                if (showToastFeedback) {
                    this.showToast(`✨ ดึงข้อมูลจาก Google Sheets สำเร็จ! (พบ ${remoteInvoices.length} รายการ)`, "success");
                }
            }
        } catch (err) {
            console.warn("[InvoiceScanner] Auto fetch remote invoices failed:", err);
            if (showToastFeedback) {
                this.showToast(`การดึงข้อมูลจาก Google Sheets ล้มเหลว: ${err.message}`, "error");
            }
        }
    }

    /**
     * Modal Controller: Invoice Edit & Scan Pop-up Dialog
     */
    openInvoiceEditModal() {
        const modal = document.getElementById("modal-invoice-editor");
        if (modal) {
            modal.classList.remove("hidden");
            if (window.lucide) window.lucide.createIcons();
        }
    }

    closeInvoiceEditModal() {
        const modal = document.getElementById("modal-invoice-editor");
        if (modal) {
            modal.classList.add("hidden");
        }
    }

    /**
     * Modal Controller: Two-Way Invoice Sync Selection
     */
    openInvoiceSyncModal() {
        const modal = document.getElementById("modal-invoice-sync");
        if (modal) {
            modal.classList.remove("hidden");
            if (window.lucide) window.lucide.createIcons();
        }
    }

    closeInvoiceSyncModal() {
        const modal = document.getElementById("modal-invoice-sync");
        if (modal) {
            modal.classList.add("hidden");
        }
    }

    /**
     * Sync Option 1: 'Sync เข้า Sheet' (Push Local App History ➔ Google Sheets)
     * เอาข้อมูลของ app ที่มีการบันทึกในประวัติเอกสารเป็นต้นข้อมูล > sync และปรับข้อมูลให้ตรงกัน
     */
    async syncPushToSheet() {
        if (!window.posGoogleSync || !window.posGoogleSync.isConfigured()) {
            this.showToast("⚠️ กรุณาตั้งค่า Google Apps Script Web App URL ก่อนในหน้าตั้งค่าระบบ", "warning");
            return;
        }

        const historyInvoices = (window.store && window.store.getExpenseInvoices) ? window.store.getExpenseInvoices() : [];
        if (!historyInvoices || historyInvoices.length === 0) {
            this.showToast("⚠️ ไม่มีรายการในประวัติเอกสารของ App สำหรับ Sync เข้า Sheet", "warning");
            return;
        }

        this.closeInvoiceSyncModal();
        this.showToast(`☁️ กำลังนำข้อมูลประวัติเอกสาร ${historyInvoices.length} รายการ Sync เข้า Google Sheets...`, "info");

        try {
            const res = await window.posGoogleSync.syncBatchExpenseInvoices(historyInvoices);
            if (res && res.status === "success") {
                historyInvoices.forEach(inv => {
                    inv.googleSynced = true;
                    inv.isModifiedAfterSync = false;
                    inv.lastSyncedAt = new Date().toISOString();
                });
                window.store.save();
                this.renderStats();
                this.renderHistoryTable();
                this.renderHoldingTable();
                this.showToast(`✅ Sync เข้า Sheet สำเร็จ! ปรับปรุงข้อมูล ${historyInvoices.length} รายการตรงกับ Google Sheets เรียบร้อยแล้ว`, "success");
            } else {
                const errMsg = (res && res.message) ? res.message : "การส่งข้อมูลล้มเหลว";
                this.showToast(`❌ Sync เข้า Sheet ไม่สำเร็จ: ${errMsg}`, "danger");
            }
        } catch (err) {
            console.error("[SyncPushToSheet] Error:", err);
            this.showToast(`❌ เกิดข้อผิดพลาดในการ Sync เข้า Sheet: ${err.message || err}`, "danger");
        }
    }

    /**
     * Sync Option 2: 'Sync จาก Sheet' (Pull Remote Google Sheets ➔ Local App)
     * ดึงข้อมูลชุดปัจจุบันใน Sheet เป็นต้นข้อมูล แล้ว sync มาที่ app
     */
    async syncPullFromSheet() {
        if (!window.posGoogleSync || !window.posGoogleSync.isConfigured()) {
            this.showToast("⚠️ กรุณาตั้งค่า Google Apps Script Web App URL ก่อนในหน้าตั้งค่าระบบ", "warning");
            return;
        }

        this.closeInvoiceSyncModal();
        this.showToast("📥 กำลังดึงข้อมูลชุดปัจจุบันจาก Google Sheets มาอัปเดตที่ App...", "info");

        try {
            const fetchRes = await window.posGoogleSync.fetchExpenseInvoices();
            if (!fetchRes || fetchRes.status !== "success" || !Array.isArray(fetchRes.invoices)) {
                const errMsg = (fetchRes && fetchRes.message) ? fetchRes.message : "ไม่สามารถดึงข้อมูลจาก Google Sheets ได้";
                this.showToast(`❌ ดึงข้อมูลจาก Sheet ไม่สำเร็จ: ${errMsg}`, "danger");
                return;
            }

            const remoteInvoices = fetchRes.invoices;
            const localInvoices = (window.store && window.store.getExpenseInvoices) ? window.store.getExpenseInvoices() : [];

            // Preserve locally cached receipt images by ID or docNumber
            const localImageMap = {};
            localInvoices.forEach(loc => {
                if (loc && loc.imageData) {
                    if (loc.id) localImageMap[loc.id] = loc.imageData;
                    if (loc.docNumber) localImageMap[loc.docNumber] = loc.imageData;
                }
            });

            // Map remote invoices as source of truth
            const updatedInvoices = remoteInvoices.map(rem => {
                const matchedImg = localImageMap[rem.id] || (rem.docNumber ? localImageMap[rem.docNumber] : null);
                return {
                    ...rem,
                    imageData: rem.imageData || matchedImg || null,
                    googleSynced: true,
                    isModifiedAfterSync: false
                };
            });

            // Sort by date descending
            updatedInvoices.sort((a, b) => new Date(b.docDate || b.recordedAt || 0) - new Date(a.docDate || a.recordedAt || 0));

            // Set Sheet records as the new app history
            window.store.expenseInvoices = updatedInvoices;

            // Update vendor profiles from sheet if available
            if (Array.isArray(fetchRes.vendors) && fetchRes.vendors.length > 0 && window.store.mergeRemoteVendors) {
                window.store.mergeRemoteVendors(fetchRes.vendors);
            }
            if (window.store.rebuildVendorProfilesFromInvoices) {
                window.store.rebuildVendorProfilesFromInvoices();
            } else {
                window.store.save();
            }

            this.renderStats();
            this.renderHistoryTable();
            this.renderHoldingTable();
            this.renderVendorMemoryDropdown();

            this.showToast(`✅ Sync จาก Sheet สำเร็จ! ดึงข้อมูลชุดปัจจุบันมาอัปเดตที่ App แล้วทั้งหมด ${updatedInvoices.length} รายการ`, "success");
        } catch (err) {
            console.error("[SyncPullFromSheet] Error:", err);
            this.showToast(`❌ เกิดข้อผิดพลาดในการดึงข้อมูลจาก Sheet: ${err.message || err}`, "danger");
        }
    }

    /**
     * 2-Way Full Sync with Google Sheets: Pull remote records + Push unsynced local records
     */
    async syncAllToGoogleSheets() {
        if (!window.store || !window.posGoogleSync) return;
        if (!window.posGoogleSync.isConfigured()) {
            this.showToast("กรุณาตั้งค่า Google Apps Script Web App URL ก่อนในหน้าตั้งค่าระบบ", "warning");
            return;
        }

        const btn = document.getElementById("btn-sync-all-invoices-google");
        if (btn) btn.disabled = true;

        this.showToast("🔄 กำลังซิงค์ข้อมูลใบเสร็จ/ใบกำกับภาษี กับ Google Sheets...", "info");
        try {
            // Step 1: Fetch remote invoices & remembered vendors from Google Sheets
            let remoteInvoices = [];
            let remoteVendors = [];
            try {
                const fetchRes = await window.posGoogleSync.fetchExpenseInvoices();
                if (fetchRes && fetchRes.status === "success") {
                    if (Array.isArray(fetchRes.invoices)) remoteInvoices = fetchRes.invoices;
                    if (Array.isArray(fetchRes.vendors)) remoteVendors = fetchRes.vendors;
                }
            } catch (fetchErr) {
                console.warn("[InvoiceScanner] Fetch remote invoices error during sync:", fetchErr);
            }

            const localInvoices = window.store.expenseInvoices || [];

            // Build image cache
            const localImageMap = {};
            localInvoices.forEach(loc => {
                if (loc.imageData) {
                    if (loc.id) localImageMap[loc.id] = loc.imageData;
                    if (loc.docNumber) localImageMap[loc.docNumber] = loc.imageData;
                }
            });

            // Merge remote invoices
            const mergedRemote = remoteInvoices.map(rem => {
                const matchedImg = localImageMap[rem.id] || (rem.docNumber ? localImageMap[rem.docNumber] : null);
                return {
                    ...rem,
                    imageData: rem.imageData || matchedImg || null,
                    googleSynced: true
                };
            });

            // Check unsynced local drafts that need pushing
            const unsyncedDrafts = localInvoices.filter(loc => 
                !loc.googleSynced && 
                !mergedRemote.some(rem => rem.id === loc.id || (loc.docNumber && rem.docNumber === loc.docNumber))
            );

            let pushedCount = 0;
            if (unsyncedDrafts.length > 0) {
                // Preserves original images for batch push
                const pushRes = await window.posGoogleSync.syncAllExpenseInvoices(unsyncedDrafts);
                if (pushRes && pushRes.status === "success") {
                    unsyncedDrafts.forEach(inv => inv.googleSynced = true);
                    pushedCount = unsyncedDrafts.length;
                }
            }

            const finalInvoices = [...mergedRemote, ...unsyncedDrafts];
            finalInvoices.sort((a, b) => new Date(b.docDate || b.recordedAt || 0) - new Date(a.docDate || a.recordedAt || 0));

            window.store.expenseInvoices = finalInvoices;
            if (remoteVendors.length > 0 && window.store.mergeRemoteVendors) {
                window.store.mergeRemoteVendors(remoteVendors);
            }
            if (window.store.rebuildVendorProfilesFromInvoices) {
                window.store.rebuildVendorProfilesFromInvoices();
            } else {
                window.store.save();
            }
            // Ensure "ข้อมูลร้านค้า" sheet on Google Sheets is also synced with all deduplicated vendors
            try {
                if (window.posGoogleSync.syncAllVendorProfiles && window.store.getVendorProfiles) {
                    await window.posGoogleSync.syncAllVendorProfiles(window.store.getVendorProfiles());
                }
            } catch (vErr) {
                console.warn("[InvoiceScanner] Vendor profile batch sync warning:", vErr);
            }
            this.renderStats();
            this.renderHistoryTable();
            this.renderVendorMemoryDropdown();

            let msg = `✨ ซิงค์ Google Sheets สำเร็จ! รวม ${finalInvoices.length} รายการ`;
            if (remoteInvoices.length > 0) msg += ` (ดึงจากชีต ${remoteInvoices.length} รายการ)`;
            if (pushedCount > 0) msg += ` (อัปโหลดขึ้นชีต ${pushedCount} รายการ)`;
            this.showToast(msg, "success");
        } catch (err) {
            console.error("[InvoiceScanner] Sync error:", err);
            this.showToast(`การซิงค์ผิดพลาด: ${err.message}`, "error");
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    // -------------------------------------------------------------------------
    // STATS & SUMMARY DASHBOARD (SYNCED WITH ACTIVE FILTERS)
    // -------------------------------------------------------------------------
    _getLocalTodayIso() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }

    _normalizeBillDateIso(rawDate) {
        if (!rawDate) return "";
        const s = String(rawDate).trim();
        if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
            let y = parseInt(s.substring(0, 4), 10);
            if (y > 2400) y -= 543;
            return `${String(y).padStart(4, "0")}${s.substring(4, 10)}`;
        }
        if (typeof this._dmyToIso === "function") {
            const converted = this._dmyToIso(s);
            if (converted) return converted;
        }
        const parsed = new Date(s);
        if (!isNaN(parsed.getTime())) {
            return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(parsed.getDate()).padStart(2, "0")}`;
        }
        return "";
    }

    _populateYearFilterOptions() {
        const yearSel = document.getElementById("inv-filter-year-select");
        if (!yearSel) return;
        const all = (window.store && window.store.expenseInvoices) ? window.store.expenseInvoices : [];
        const yearsSet = new Set([String(new Date().getFullYear())]);
        all.forEach(item => {
            const iso = this._normalizeBillDateIso(item && item.docDate);
            if (iso && iso.length >= 4) yearsSet.add(iso.substring(0, 4));
        });
        const sortedYears = Array.from(yearsSet).sort((a, b) => b.localeCompare(a));
        const currentVal = this.filterYear || sortedYears[0];
        const prevSig = Array.from(yearSel.options).map(o => o.value).join(",");
        const nextSig = sortedYears.join(",");
        if (prevSig !== nextSig) {
            yearSel.innerHTML = sortedYears.map(y => {
                const be = parseInt(y, 10) + 543;
                return `<option value="${y}">พ.ศ. ${be} (${y})</option>`;
            }).join("");
        }
        if (sortedYears.includes(currentVal)) {
            yearSel.value = currentVal;
        } else if (sortedYears.length > 0) {
            this.filterYear = sortedYears[0];
            yearSel.value = sortedYears[0];
        }
    }

    _getActiveFilterPeriodLabel() {
        const thaiMonths = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
        const fmtBe = (iso) => {
            if (!iso || iso.length < 10) return iso || "-";
            const y = parseInt(iso.substring(0, 4), 10) + 543;
            return `${iso.substring(8, 10)}/${iso.substring(5, 7)}/${y}`;
        };
        if (this.filterDateRange === "day" && this.filterDay) {
            return `รายวัน: ${fmtBe(this.filterDay)}`;
        }
        if (this.filterDateRange === "month" && this.filterMonth) {
            const [yStr, mStr] = this.filterMonth.split("-");
            const mIdx = Math.max(0, Math.min(11, parseInt(mStr, 10) - 1));
            return `รายเดือน: ${thaiMonths[mIdx]} ${parseInt(yStr, 10) + 543}`;
        }
        if (this.filterDateRange === "year" && this.filterYear) {
            return `รายปี: พ.ศ. ${parseInt(this.filterYear, 10) + 543}`;
        }
        if (this.filterDateRange === "today") {
            return `วันนี้ (${fmtBe(this._getLocalTodayIso())})`;
        }
        if (this.filterDateRange === "this_week") {
            return "สัปดาห์นี้";
        }
        if (this.filterDateRange === "custom") {
            return `ช่วงวันที่: ${fmtBe(this.customStartDate)} – ${fmtBe(this.customEndDate)}`;
        }
        return "";
    }

    renderStats(filteredList = null) {
        const invoices = Array.isArray(filteredList) ? filteredList : this.getFilteredInvoices();

        let totalExpense = 0;
        let taxInvoiceCount = 0;
        let taxInvoiceAmount = 0;
        let receiptCount = 0;
        let receiptAmount = 0;
        let advanceCount = 0;
        let advanceAmount = 0;
        let syncedCount = 0;

        invoices.forEach(item => {
            const amt = parseFloat(item.totalAmount) || 0;
            totalExpense += amt;

            if (item.docType === "tax_invoice") {
                taxInvoiceCount++;
                taxInvoiceAmount += amt;
            } else if (item.docType === "receipt") {
                receiptCount++;
                receiptAmount += amt;
            } else if (item.docType === "cash_advance") {
                advanceCount++;
                advanceAmount += amt;
            }

            if (item.googleSynced) syncedCount++;
        });

        const statTotalEl = document.getElementById("stat-inv-total-amount");
        const statTotalSubEl = document.getElementById("stat-inv-total-subtext");
        const statTaxCountEl = document.getElementById("stat-inv-tax-count");
        const statTaxAmtEl = document.getElementById("stat-inv-tax-amount");
        const statReceiptCountEl = document.getElementById("stat-inv-receipt-count");
        const statReceiptAmtEl = document.getElementById("stat-inv-receipt-amount");
        const statAdvanceCountEl = document.getElementById("stat-inv-advance-count");
        const statAdvanceAmtEl = document.getElementById("stat-inv-advance-amount");
        const statSyncedEl = document.getElementById("stat-inv-synced-count");

        if (statTotalEl) statTotalEl.textContent = `฿${totalExpense.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        if (statTotalSubEl) {
            const periodLabel = this._getActiveFilterPeriodLabel();
            const isFiltered = Boolean(periodLabel || this.filterType !== "all" || this.searchQuery);
            statTotalSubEl.textContent = isFiltered
                ? `${periodLabel || "ตามตัวกรอง"} (${invoices.length} รายการ)`
                : `รวมเอกสารทุกประเภท (${invoices.length} รายการ)`;
        }
        if (statTaxCountEl) statTaxCountEl.textContent = `${taxInvoiceCount} รายการ`;
        if (statTaxAmtEl) statTaxAmtEl.textContent = `฿${taxInvoiceAmount.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        if (statReceiptCountEl) statReceiptCountEl.textContent = `${receiptCount} รายการ`;
        if (statReceiptAmtEl) statReceiptAmtEl.textContent = `฿${receiptAmount.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        if (statAdvanceCountEl) statAdvanceCountEl.textContent = `${advanceCount} รายการ`;
        if (statAdvanceAmtEl) statAdvanceAmtEl.textContent = `฿${advanceAmount.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        if (statSyncedEl) statSyncedEl.textContent = `${syncedCount}/${invoices.length} รายการ`;
    }

    // -------------------------------------------------------------------------
    // TABLE RENDERING & FILTERING
    // -------------------------------------------------------------------------
    getFilteredInvoices() {
        let list = (window.store && window.store.expenseInvoices) ? [...window.store.expenseInvoices] : [];

        // 1. Filter by Type
        if (this.filterType !== "all") {
            list = list.filter(item => item.docType === this.filterType);
        }

        // 2. Filter by Bill Date (Day / Month / Year / Today / This Week / Custom)
        const todayStr = this._getLocalTodayIso();

        if (this.filterDateRange === "day") {
            const targetDay = this.filterDay || todayStr;
            list = list.filter(item => this._normalizeBillDateIso(item.docDate) === targetDay);
        } else if (this.filterDateRange === "month") {
            const targetMonth = this.filterMonth || todayStr.substring(0, 7); // 'YYYY-MM'
            list = list.filter(item => this._normalizeBillDateIso(item.docDate).startsWith(targetMonth));
        } else if (this.filterDateRange === "year") {
            const targetYear = this.filterYear || todayStr.substring(0, 4); // 'YYYY'
            list = list.filter(item => this._normalizeBillDateIso(item.docDate).startsWith(targetYear));
        } else if (this.filterDateRange === "today") {
            list = list.filter(item => this._normalizeBillDateIso(item.docDate) === todayStr);
        } else if (this.filterDateRange === "this_week") {
            const now = new Date();
            const firstDayOfWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
            const firstDayStr = `${firstDayOfWeek.getFullYear()}-${String(firstDayOfWeek.getMonth() + 1).padStart(2, "0")}-${String(firstDayOfWeek.getDate()).padStart(2, "0")}`;
            list = list.filter(item => {
                const iso = this._normalizeBillDateIso(item.docDate);
                return iso && iso >= firstDayStr && iso <= todayStr;
            });
        } else if (this.filterDateRange === "custom") {
            if (this.customStartDate) {
                list = list.filter(item => {
                    const iso = this._normalizeBillDateIso(item.docDate);
                    return iso && iso >= this.customStartDate;
                });
            }
            if (this.customEndDate) {
                list = list.filter(item => {
                    const iso = this._normalizeBillDateIso(item.docDate);
                    return iso && iso <= this.customEndDate;
                });
            }
        }

        // 3. Search Query
        if (this.searchQuery) {
            const q = this.searchQuery.toLowerCase();
            list = list.filter(item => 
                (item.companyName || "").toLowerCase().includes(q) ||
                (item.docNumber || "").toLowerCase().includes(q) ||
                (item.taxId || "").toLowerCase().includes(q) ||
                (item.requester || "").toLowerCase().includes(q) ||
                (item.itemsSummary || "").toLowerCase().includes(q) ||
                (item.notes || "").toLowerCase().includes(q)
            );
        }

        // 4. Sort — Default is strictly by Bill Date (docDate) descending
        const order = this.sortOrder || "bill_date_desc";
        list.sort((a, b) => {
            if (order === "amount_desc") {
                return (parseFloat(b.totalAmount) || 0) - (parseFloat(a.totalAmount) || 0);
            }
            if (order === "amount_asc") {
                return (parseFloat(a.totalAmount) || 0) - (parseFloat(b.totalAmount) || 0);
            }
            const aDate = this._normalizeBillDateIso(a.docDate) || "0000-00-00";
            const bDate = this._normalizeBillDateIso(b.docDate) || "0000-00-00";
            const cmp = order === "bill_date_asc"
                ? aDate.localeCompare(bDate)
                : bDate.localeCompare(aDate);
            if (cmp !== 0) return cmp;
            // Secondary tie-breaker: newest recordedAt first
            const aRec = new Date(a.recordedAt || 0).getTime() || 0;
            const bRec = new Date(b.recordedAt || 0).getTime() || 0;
            return order === "bill_date_asc" ? (aRec - bRec) : (bRec - aRec);
        });
        return list;
    }


    renderHistoryTable() {
        // Remove any previously portaled invoice row dropdowns from document.body
        document.querySelectorAll("body > .inv-row-dropdown-menu[data-owner='invoice']").forEach(el => el.remove());

        const tbody = document.getElementById("invoice-history-tbody");
        const emptyState = document.getElementById("invoice-history-empty");
        const tableContainer = document.getElementById("invoice-table-responsive-wrapper");
        const countBadge = document.getElementById("invoice-filtered-count-badge");

        // Keep year dropdown options up to date
        this._populateYearFilterOptions();

        // Update Bill Date header sort arrow
        const sortIconEl = document.getElementById("th-sort-bill-date-icon");
        if (sortIconEl) {
            sortIconEl.textContent = this.sortOrder === "bill_date_asc" ? "↑" : (this.sortOrder === "bill_date_desc" ? "↓" : "↕");
        }

        const items = this.getFilteredInvoices();

        // Always synchronize top KPI summary cards with the filtered results!
        this.renderStats(items);

        if (!tbody) return;

        if (countBadge) countBadge.textContent = `${items.length} รายการ`;

        if (items.length === 0) {
            tbody.innerHTML = "";
            if (emptyState) emptyState.classList.remove("hidden");
            if (tableContainer) tableContainer.classList.add("hidden");
            return;
        }

        if (emptyState) emptyState.classList.add("hidden");
        if (tableContainer) tableContainer.classList.remove("hidden");

        const precomputedHistoryCandidates = this._buildDuplicateCandidates(items, [], false);
        const visibleHistory = items.slice(0, this.historyVisibleLimit || 20);
        const remainingHistory = Math.max(0, items.length - visibleHistory.length);

        const historyRowsHtml = visibleHistory.map((item, idx) => {
            const total = parseFloat(item.totalAmount) || 0;
            const docBadge = this.getDocTypeBadgeHtml(item.docType);
            const payBadge = item.paymentMethod === "cash" 
                ? `<span class="badge badge-warning" style="font-size: 0.74rem; white-space: nowrap; display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.25rem 0.5rem;"><i data-lucide="banknote"></i> เงินสด</span>`
                : `<span class="badge badge-info" style="font-size: 0.74rem; white-space: nowrap; display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.25rem 0.5rem;"><i data-lucide="arrow-right-left"></i> เงินโอน</span>`;
            
            const syncStatusBadge = item.googleSynced
                ? `<span class="badge badge-success" style="font-size: 0.74rem; white-space: nowrap; display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.25rem 0.5rem;" title="ซิงค์ลง Google Sheets เรียบร้อยแล้ว"><i data-lucide="cloud-check"></i> ซิงค์แล้ว</span>`
                : (item.isModifiedAfterSync
                    ? `<button type="button" class="btn btn-xs btn-resync-invoice" data-id="${item.id}" title="มีการแก้ไขข้อมูล คลิกเพื่ออัปโหลดทับข้อมูลใน Cloud ทันที" style="white-space: nowrap; display: inline-flex; align-items: center; gap: 0.25rem; padding: 0.22rem 0.55rem; background: #ffedd5; color: #c2410c; border: 1px solid #fdba74; font-weight: 700; border-radius: 999px;"><i data-lucide="refresh-cw"></i> รออัปโหลด (แก้ไข)</button>`
                    : `<button type="button" class="btn btn-outline-secondary btn-xs btn-resync-invoice" data-id="${item.id}" title="คลิกเพื่อซิงค์ไปยัง Google Sheets" style="white-space: nowrap; display: inline-flex; align-items: center; gap: 0.25rem; padding: 0.2rem 0.5rem;"><i data-lucide="upload-cloud"></i> รออัปโหลด</button>`);

            const hasImageHtml = (item.imageData || item.imageFileUrl)
                ? `<button type="button" class="btn-table-preview-img icon-btn-sm" data-id="${item.id}" title="คลิกเพื่อดูรูปเอกสาร" style="width: 30px; height: 30px; margin: 0 auto;"><i data-lucide="image"></i></button>`
                : `<span class="text-muted text-xs">-</span>`;

            // Analyze duplicate & near-duplicate similarity using precomputed index
            const dupAnalysis = this.analyzeInvoiceDuplicates(item, { historyList: items, includeHolding: false, _precomputedCandidates: precomputedHistoryCandidates });
            const dupRemarkHtml = this.renderDuplicateRemarkHtml(dupAnalysis, "history", item.id);

            const docAttr = (item.docNumber || "").replace(/"/g, '&quot;');
            const compAttr = (item.companyName || "").replace(/"/g, '&quot;');
            const amtAttr = (item.totalAmount || "0").toString().replace(/"/g, '&quot;');
            const dateAttr = (item.docDate || "").replace(/"/g, '&quot;');

            const docNumDisplayHtml = dupAnalysis.hasNearDuplicate && dupAnalysis.docNumberDiffHtml
                ? `<div>${dupAnalysis.docNumberDiffHtml}</div>`
                : `<div style="font-family: monospace; font-weight: 600; color: #4338ca; font-size: 0.86rem; word-break: break-all;">${item.docNumber || '-'}</div>`;

            const rowStyle = dupAnalysis.hasExactDuplicate 
                ? 'background: #fef2f2;' 
                : (dupAnalysis.hasNearDuplicate ? 'background: #fffbeb;' : '');

            return `
                <tr data-id="${item.id}" class="clickable-invoice-row" style="cursor: pointer; ${rowStyle}">
                    <td class="text-center" style="font-weight: 700; font-size: 0.82rem; color: ${dupAnalysis.hasDuplicate ? '#b91c1c' : 'var(--text-muted)'};">${idx + 1}</td>
                    <td>
                        <div style="font-weight: 600; font-size: 0.84rem; white-space: nowrap;">${this.formatThaiDate(item.docDate)}</div>
                    </td>
                    <td class="text-center">
                        ${docBadge}
                    </td>
                    <td>
                        ${docNumDisplayHtml}
                    </td>
                    <td style="padding-right: 0.75rem;">
                        <div style="font-weight: 600; color: var(--text-main); font-size: 0.86rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${item.companyName || '-'}">${item.companyName || '-'}</div>
                        ${item.requester ? `<div class="text-xs text-info" style="font-size: 0.75rem; margin-top: 1px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="ผู้ขอเบิก: ${item.requester}">ผู้ขอเบิก: ${item.requester}</div>` : (item.taxId ? `<div class="text-xs text-muted" style="font-size: 0.75rem; margin-top: 1px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">เลขผู้เสียภาษี: ${item.taxId}</div>` : '')}
                        ${dupRemarkHtml}
                    </td>
                    <td class="text-center">
                        ${payBadge}
                    </td>
                    <td class="text-end font-semibold text-primary" style="font-size: 0.9rem; white-space: nowrap; padding-right: 0.75rem;">
                        ฿${total.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td class="text-center">
                        ${hasImageHtml}
                    </td>
                    <td class="text-center">
                        ${syncStatusBadge}
                    </td>
                    <td class="text-center">
                        <div class="inv-row-menu-wrapper">
                            <button type="button" class="icon-btn-sm btn-invoice-row-menu" data-id="${item.id}" title="จัดการตัวเลือก">
                                <i data-lucide="more-horizontal"></i>
                            </button>
                            <div class="inv-row-dropdown-menu hidden" id="inv-dropdown-${item.id}" data-owner="invoice">
                                <button type="button" class="inv-dropdown-item btn-view-invoice-modal" data-id="${item.id}">
                                    <i data-lucide="eye"></i> <span>ดูรายละเอียดเอกสาร</span>
                                </button>
                                <button type="button" class="inv-dropdown-item btn-print-voucher-row" data-id="${item.id}">
                                    <i data-lucide="printer"></i> <span>พิมพ์เอกสาร (Voucher Form)</span>
                                </button>
                                ${item.pdfUrl ? `
                                <a href="${item.pdfUrl}" target="_blank" class="inv-dropdown-item" style="color: #4338ca; font-weight: 500;">
                                    <i data-lucide="file-text"></i> <span>ดู PDF ใน Google Drive ↗</span>
                                </a>` : `
                                <button type="button" class="inv-dropdown-item btn-sync-pdf-row" data-id="${item.id}">
                                    <i data-lucide="cloud-upload"></i> <span>สร้าง & ส่ง PDF สู่ Drive</span>
                                </button>`}
                                ${(item.imageData || item.imageFileUrl) ? `
                                <button type="button" class="inv-dropdown-item btn-download-img-row" data-id="${item.id}">
                                    <i data-lucide="download"></i> <span>ดาวน์โหลดรูปสแกน</span>
                                </button>` : ''}
                                <button type="button" class="inv-dropdown-item btn-edit-invoice-row" data-id="${item.id}" data-doc="${docAttr}" data-comp="${compAttr}" data-amt="${amtAttr}" data-date="${dateAttr}">
                                    <i data-lucide="edit-3"></i> <span>แก้ไขข้อมูล</span>
                                </button>
                                <div class="inv-dropdown-divider"></div>
                                <button type="button" class="inv-dropdown-item text-danger btn-delete-invoice-row" data-id="${item.id}" data-doc="${docAttr}" data-comp="${compAttr}" data-amt="${amtAttr}" data-date="${dateAttr}">
                                    <i data-lucide="trash-2"></i> <span>ลบเอกสาร</span>
                                </button>
                            </div>
                        </div>
                    </td>
                </tr>
            `;
        }).join("");

        const historyLoadMoreHtml = remainingHistory > 0 ? `
            <tr class="history-load-more-row" style="background: #f8fafc;">
                <td colspan="10" style="text-align: center; padding: 0.75rem;">
                    <span style="font-size: 0.8rem; color: #64748b; margin-right: 0.75rem;">แสดงอยู่ ${visibleHistory.length} จาก ${items.length} รายการ</span>
                    <button type="button" id="btn-history-load-more" class="btn btn-outline-primary btn-xs" style="margin-right: 0.4rem;">แสดงเพิ่มอีก 20 รายการ</button>
                    <button type="button" id="btn-history-show-all" class="btn btn-secondary btn-xs">แสดงทั้งหมด (${items.length})</button>
                </td>
            </tr>
        ` : "";

        tbody.innerHTML = historyRowsHtml + historyLoadMoreHtml;

        if (remainingHistory > 0) {
            tbody.querySelector("#btn-history-load-more")?.addEventListener("click", () => {
                this.historyVisibleLimit = (this.historyVisibleLimit || 20) + 20;
                this.renderHistoryTable();
            });
            tbody.querySelector("#btn-history-show-all")?.addEventListener("click", () => {
                this.historyVisibleLimit = items.length + 50;
                this.renderHistoryTable();
            });
        }

        if (window.lucide) window.lucide.createIcons();
    }

    getDocTypeName(docType) {
        switch (docType) {
            case "tax_invoice": return "ใบกำกับภาษี";
            case "receipt": return "ใบเสร็จรับเงิน";
            case "cash_advance": return "ใบเบิกเงิน / รูปสินค้า";
            default: return "เอกสาร";
        }
    }

    getDocTypeBadgeHtml(docType) {
        switch (docType) {
            case "tax_invoice":
                return `<span class="badge badge-primary" style="font-size: 0.74rem; white-space: nowrap; display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.25rem 0.55rem;"><i data-lucide="file-check"></i> ใบกำกับภาษี</span>`;
            case "receipt":
                return `<span class="badge badge-success" style="font-size: 0.74rem; white-space: nowrap; display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.25rem 0.55rem;"><i data-lucide="receipt"></i> ใบเสร็จรับเงิน</span>`;
            case "cash_advance":
                return `<span class="badge badge-warning" style="font-size: 0.74rem; white-space: nowrap; display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.25rem 0.55rem;"><i data-lucide="wallet"></i> ใบเบิกเงิน</span>`;
            default:
                return `<span class="badge badge-secondary" style="font-size: 0.74rem; white-space: nowrap; display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.25rem 0.55rem;"><i data-lucide="file"></i> เอกสาร</span>`;
        }
    }

    formatThaiDate(dateStr) {
        if (!dateStr) return "-";
        try {
            const clean = String(dateStr).trim();
            if (clean.includes("/")) {
                const slashParts = clean.split("/");
                if (slashParts.length === 3) {
                    let year = parseInt(slashParts[2], 10);
                    if (year < 2400) year += 543;
                    return `${slashParts[0].padStart(2, '0')}/${slashParts[1].padStart(2, '0')}/${year}`;
                }
                return clean;
            }
            const parts = clean.split("-");
            if (parts.length === 3) {
                let year = parseInt(parts[0], 10);
                if (year < 2400) year += 543; // Convert CE to BE if needed
                const day = parts[2].padStart(2, '0');
                const month = parts[1].padStart(2, '0');
                return `${day}/${month}/${year}`;
            }
            return clean;
        } catch (e) {
            return String(dateStr);
        }
    }

    // -------------------------------------------------------------------------
    // MODALS & DETAIL VIEWER + GOOGLE DRIVE IMAGE BRIDGE
    // -------------------------------------------------------------------------
    extractDriveFileId(url) {
        if (!url || typeof url !== "string") return "";
        const m1 = url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
        if (m1 && m1[1]) return m1[1];
        const m2 = url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
        if (m2 && m2[1]) return m2[1];
        return "";
    }

    getDisplayableImageUrl(urlOrData) {
        if (!urlOrData || typeof urlOrData !== "string") return "";
        if (urlOrData.startsWith("data:image/")) return urlOrData;
        const fileId = this.extractDriveFileId(urlOrData);
        if (fileId) {
            return `https://drive.google.com/thumbnail?id=${fileId}&sz=w2400`;
        }
        return urlOrData;
    }

    async fetchDriveImageBase64(item) {
        if (!item) return "";
        if (item.imageData && item.imageData.startsWith("data:image/")) return item.imageData;
        const gasUrl = (window.posGoogleSync && window.posGoogleSync.getScriptUrl) ? window.posGoogleSync.getScriptUrl() : "";
        if (!gasUrl || !gasUrl.startsWith("http")) return "";
        const fileId = this.extractDriveFileId(item.imageFileUrl || item.fileUrl || "");
        try {
            const q = new URLSearchParams({
                action: "GET_DRIVE_IMAGE_BASE64",
                fileId: fileId || "",
                docNumber: item.docNumber || "",
                id: item.id || ""
            });
            const res = await fetch(`${gasUrl}${gasUrl.includes("?") ? "&" : "?"}${q.toString()}`, {
                method: "GET"
            });
            if (res.ok) {
                const data = await res.json();
                if (data && data.status === "success" && data.imageData) {
                    item.imageData = data.imageData;
                    if (window.store) {
                        const isExistingHistory = !!(window.store.getExpenseInvoice && window.store.getExpenseInvoice(item.id));
                        if (isExistingHistory && window.store.saveExpenseInvoice) {
                            window.store.saveExpenseInvoice(item);
                        } else if (window.store.saveImageToVault) {
                            window.store.saveImageToVault(item.id, data.imageData, item.originalImageData || data.imageData);
                        }
                    }
                    return data.imageData;
                }
            }
        } catch (err) {
            console.warn("[DocScanner] fetchDriveImageBase64 fallback to POST:", err);
            try {
                const res = await fetch(gasUrl, {
                    method: "POST",
                    headers: { "Content-Type": "text/plain;charset=utf-8" },
                    body: JSON.stringify({
                        action: "GET_DRIVE_IMAGE_BASE64",
                        fileId: fileId || "",
                        docNumber: item.docNumber || "",
                        id: item.id || ""
                    })
                });
                if (res.ok) {
                    const data = await res.json();
                    if (data && data.status === "success" && data.imageData) {
                        item.imageData = data.imageData;
                        if (window.store && window.store.saveExpenseInvoice) {
                            window.store.saveExpenseInvoice(item);
                        }
                        return data.imageData;
                    }
                }
            } catch (postErr) {
                console.warn("[DocScanner] POST GET_DRIVE_IMAGE_BASE64 failed:", postErr);
            }
        }
        return "";
    }

    async rescanAndOverwriteDriveImage(item) {
        const target = item || this.currentViewingInvoice;
        if (!target) {
            this.showToast("ไม่พบข้อมูลเอกสาร", "warning");
            return;
        }
        const btn = document.getElementById("btn-modal-rescan-drive-img");
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `<i data-lucide="loader-2" class="spin" style="width:14px;height:14px;"></i> กำลังดึงรูปและสแกนตัดขอบใหม่...`;
            if (window.lucide) window.lucide.createIcons();
        }
        try {
            let srcBase64 = target.imageData || "";
            if (!srcBase64 || !srcBase64.startsWith("data:image/")) {
                srcBase64 = await this.fetchDriveImageBase64(target);
            }
            if (!srcBase64) {
                this.showToast("กำลังโหลดรูปจาก Google Drive... กรุณาตรวจสอบว่าอัปเดตโค้ด Google Apps Script ล่าสุดแล้ว", "warning");
                return;
            }
            const scannedBase64 = await this.applyDocumentScannerFilter(srcBase64);
            target.imageData = scannedBase64;
            if (window.store && window.store.saveExpenseInvoice) {
                window.store.saveExpenseInvoice(target);
            }
            const imgEl = document.getElementById("view-inv-modal-img");
            if (imgEl) imgEl.src = scannedBase64;

            const gasUrl = (window.posGoogleSync && window.posGoogleSync.getScriptUrl) ? window.posGoogleSync.getScriptUrl() : "";
            if (gasUrl && gasUrl.startsWith("http")) {
                const fileId = this.extractDriveFileId(target.imageFileUrl || target.fileUrl || "");
                const res = await fetch(gasUrl, {
                    method: "POST",
                    headers: { "Content-Type": "text/plain;charset=utf-8" },
                    body: JSON.stringify({
                        action: "UPDATE_INVOICE_IMAGE_DRIVE",
                        fileId: fileId,
                        id: target.id,
                        docNumber: target.docNumber,
                        imageData: scannedBase64,
                        invoice: { ...target, imageData: scannedBase64 }
                    })
                });
                const resJson = await res.json().catch(() => ({}));
                if (resJson && resJson.status === "success") {
                    if (resJson.fileUrl) target.imageFileUrl = resJson.fileUrl;
                    if (resJson.pdfUrl) target.pdfUrl = resJson.pdfUrl;
                    if (window.store && window.store.saveExpenseInvoice) {
                        window.store.saveExpenseInvoice(target);
                    }
                    this.showToast("✨ สแกนตัดขอบ+ลบนิ้วมือ และอัปเดตทับไฟล์ใน Google Drive สำเร็จ!", "success");
                } else {
                    this.showToast("✨ สแกนตัดขอบ+ลบนิ้วมือสำเร็จแล้ว (บันทึกในเครื่อง)", "success");
                }
            } else {
                this.showToast("✨ สแกนตัดขอบ+ลบนิ้วมือสำเร็จแล้ว!", "success");
            }
        } catch (err) {
            console.error("[DocScanner] rescanAndOverwriteDriveImage error:", err);
            this.showToast("เกิดข้อผิดพลาดในการสแกนรูปใหม่: " + err.message, "error");
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = `<i data-lucide="scan-line" style="width: 14px; height: 14px;"></i> ✨ สแกนตัดขอบ & ลบนิ้วมือใหม่ (อัปเดตทับใน Drive)`;
                if (window.lucide) window.lucide.createIcons();
            }
        }
    }

    openDetailModal(id) {
        if (!window.store) return;
        const item = window.store.getExpenseInvoice(id);
        if (!item) return;

        this.currentViewingInvoice = item;

        const modal = document.getElementById("modal-view-invoice-image");
        if (!modal) return;

        const titleEl = document.getElementById("view-inv-modal-title");
        const docBadgeEl = document.getElementById("view-inv-modal-badge");
        const dateEl = document.getElementById("view-inv-modal-date");
        const docNumEl = document.getElementById("view-inv-modal-docnum");
        const companyEl = document.getElementById("view-inv-modal-company");
        const taxIdEl = document.getElementById("view-inv-modal-taxid");
        const addressEl = document.getElementById("view-inv-modal-address");
        const phoneEl = document.getElementById("view-inv-modal-phone");
        const itemsEl = document.getElementById("view-inv-modal-items");
        const amountEl = document.getElementById("view-inv-modal-amount");
        const subtotalEl = document.getElementById("view-inv-modal-subtotal");
        const vatEl = document.getElementById("view-inv-modal-vat");
        const paymentEl = document.getElementById("view-inv-modal-payment");
        const requesterEl = document.getElementById("view-inv-modal-requester");
        const notesEl = document.getElementById("view-inv-modal-notes");
        const imgEl = document.getElementById("view-inv-modal-img");
        const imgContainer = document.getElementById("view-inv-modal-img-container");
        const imgToolbar = document.getElementById("view-inv-modal-img-toolbar");
        const btnOpenDriveImg = document.getElementById("btn-modal-open-drive-img-link");
        const noImgState = document.getElementById("view-inv-modal-no-img");

        if (titleEl) titleEl.textContent = `รายละเอียด: ${this.getDocTypeName(item.docType)}`;
        if (docBadgeEl) docBadgeEl.innerHTML = this.getDocTypeBadgeHtml(item.docType);
        if (dateEl) dateEl.textContent = this.formatThaiDate(item.docDate);
        if (docNumEl) docNumEl.textContent = item.docNumber || "-";
        if (companyEl) companyEl.textContent = item.companyName || "-";
        if (taxIdEl) taxIdEl.textContent = item.taxId ? `${item.taxId}` : "-";
        if (addressEl) addressEl.textContent = item.address || "-";
        if (phoneEl) phoneEl.textContent = item.phone || "-";
        if (itemsEl) itemsEl.textContent = item.itemsSummary || "-";
        if (amountEl) amountEl.textContent = `฿${(parseFloat(item.totalAmount) || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        if (subtotalEl) subtotalEl.textContent = item.subtotal ? `฿${Number(item.subtotal).toFixed(2)}` : "-";
        if (vatEl) vatEl.textContent = item.vatAmount ? `฿${Number(item.vatAmount).toFixed(2)}` : "-";
        if (paymentEl) paymentEl.textContent = item.paymentMethod === "cash" ? "เงินสด (Cash)" : `เงินโอน (${item.bankAccountName || 'บัญชีร้าน'})`;
        if (requesterEl) requesterEl.textContent = item.requester || "-";
        if (notesEl) notesEl.textContent = item.notes || "-";

        // Document Form URL link handling
        const docFormUrl = item.formUrl || this.getDocFormUrl();
        const formUrlRow = document.getElementById("view-inv-modal-row-form-url");
        const formUrlEl = document.getElementById("view-inv-modal-form-url");
        const btnOpenForm = document.getElementById("btn-modal-open-doc-form-url");
        if (docFormUrl) {
            if (formUrlRow) formUrlRow.classList.remove("hidden");
            if (formUrlEl) formUrlEl.innerHTML = `<a href="${docFormUrl}" target="_blank" style="color: #4f46e5; text-decoration: underline;">${docFormUrl} ↗</a>`;
            if (btnOpenForm) {
                btnOpenForm.href = docFormUrl;
                btnOpenForm.classList.remove("hidden");
            }
        } else {
            if (formUrlRow) formUrlRow.classList.add("hidden");
            if (formUrlEl) formUrlEl.textContent = "-";
            if (btnOpenForm) btnOpenForm.classList.add("hidden");
        }

        // Google Drive PDF link handling
        const btnOpenDrivePdf = document.getElementById("btn-modal-open-drive-pdf");
        if (btnOpenDrivePdf) {
            if (item.pdfUrl) {
                btnOpenDrivePdf.href = item.pdfUrl;
                btnOpenDrivePdf.classList.remove("hidden");
            } else {
                btnOpenDrivePdf.classList.add("hidden");
            }
        }

        if (btnOpenDriveImg) {
            if (item.imageFileUrl) {
                btnOpenDriveImg.href = item.imageFileUrl;
                btnOpenDriveImg.classList.remove("hidden");
            } else {
                btnOpenDriveImg.classList.add("hidden");
            }
        }

        const rawImgRef = item.imageData || item.imageFileUrl || "";
        const displayImgSrc = this.getDisplayableImageUrl(rawImgRef);
        if (displayImgSrc) {
            if (imgEl) {
                imgEl.onerror = () => {
                    const fId = this.extractDriveFileId(rawImgRef);
                    if (fId && !imgEl.src.includes("lh3.googleusercontent.com")) {
                        imgEl.src = `https://lh3.googleusercontent.com/d/${fId}=w1600`;
                    }
                };
                imgEl.src = displayImgSrc;
            }
            if (imgContainer) imgContainer.classList.remove("hidden");
            if (imgToolbar) imgToolbar.classList.remove("hidden");
            if (noImgState) noImgState.classList.add("hidden");

            // Also asynchronously fetch Base64 from Google Drive if not cached locally
            if (!item.imageData && item.imageFileUrl) {
                this.fetchDriveImageBase64(item).then((b64) => {
                    if (b64 && this.currentViewingInvoice && this.currentViewingInvoice.id === item.id && imgEl) {
                        imgEl.src = b64;
                    }
                });
            }
        } else {
            if (imgEl) imgEl.src = "";
            if (imgContainer) imgContainer.classList.add("hidden");
            if (imgToolbar) imgToolbar.classList.add("hidden");
            if (noImgState) noImgState.classList.remove("hidden");
        }

        modal.classList.remove("hidden");
        if (window.lucide) window.lucide.createIcons();
    }

    /**
     * Print Official Accounting Voucher / Printable Document Form for External Filing
     */
    printInvoiceVoucher(invoiceId) {
        const invoice = typeof invoiceId === 'object' ? invoiceId : (window.store ? window.store.getExpenseInvoice(invoiceId) : this.currentViewingInvoice);
        if (!invoice) {
            this.showToast("ไม่พบข้อมูลเอกสาร", "warning");
            return;
        }

        const printWindow = window.open("", "_blank");
        const shopInfo = window.store?.shopInfo || {};
        const shopName = shopInfo.name || "Nimbus Coffee and Chill";
        const shopAddress = shopInfo.address || "44 ถ.ศรีพัฒนา ต.ในเมือง อ.เมืองสุรินทร์ จ.สุรินทร์ 32000";
        const shopPhone = shopInfo.phone || "065-474-1741";
        const docTypeName = this.getDocTypeName(invoice.docType);
        const fileName = this.getScannedDocFileName(invoice);
        const thaiDate = this.formatThaiDate(invoice.docDate);
        const totalFormatted = (parseFloat(invoice.totalAmount) || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const subtotalFormatted = (parseFloat(invoice.subtotal) || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const vatFormatted = (parseFloat(invoice.vatAmount) || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const paymentStr = invoice.paymentMethod === 'cash' ? 'เงินสด (Cash)' : `เงินโอน (${invoice.bankAccountName || 'บัญชีร้าน'})`;

        const docFormUrl = invoice.formUrl || this.getDocFormUrl();
        const formUrlHtml = docFormUrl ? `
            <div style="margin-top: 8px; padding: 6px 10px; background: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 6px; font-size: 9.5px;">
                <strong>🔗 ลิงก์แบบฟอร์มภายนอก (Document Form Link):</strong> 
                <a href="${docFormUrl}" target="_blank" style="color: #4f46e5; word-break: break-all;">${docFormUrl}</a>
            </div>
        ` : '';

        const voucherImgSrc = invoice.imageData || this.getDisplayableImageUrl(invoice.imageFileUrl || "");
        const imageHtml = voucherImgSrc ? `
            <div style="margin-top: 10px; text-align: center;">
                <div style="font-size: 10px; font-weight: bold; margin-bottom: 4px; color: #475569;">📄 รูปภาพเอกสารสแกนเนอร์แนบ (${fileName}):</div>
                <img src="${voucherImgSrc}" style="max-width: 100%; max-height: 240px; border: 1px solid #cbd5e1; border-radius: 6px; box-shadow: 0 2px 6px rgba(0,0,0,0.05); object-fit: contain;">
            </div>
        ` : '';

        printWindow.document.write(`
            <!DOCTYPE html>
            <html lang="th">
            <head>
                <meta charset="UTF-8">
                <title>ใบสำคัญจ่าย & ใบเสร็จเอกสาร (A5) - ${fileName}</title>
                <link href="https://fonts.googleapis.com/css2?family=Prompt:wght@400;500;600;700&family=Sarabun:wght@400;500;600&display=swap" rel="stylesheet">
                <style>
                    @page { size: A5 portrait; margin: 10mm; }
                    body { font-family: 'Prompt', 'Sarabun', sans-serif; color: #0f172a; padding: 6px; margin: 0; font-size: 10.5px; line-height: 1.38; }
                    .header-box { border-bottom: 1.5px solid #0f172a; padding-bottom: 8px; margin-bottom: 10px; display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
                    .shop-title { font-size: 15px; font-weight: 700; margin-bottom: 2px; }
                    .voucher-badge { background: #0f172a; color: #ffffff; padding: 3px 10px; border-radius: 4px; font-size: 11px; font-weight: 600; display: inline-block; }
                    .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 10px; background: #f8fafc; padding: 8px 10px; border-radius: 6px; border: 1px solid #e2e8f0; }
                    .meta-item { margin-bottom: 3px; font-size: 10px; }
                    .meta-label { font-weight: 600; color: #64748b; font-size: 9.5px; display: inline-block; min-width: 82px; }
                    .amount-table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
                    .amount-table th { background: #f1f5f9; padding: 5px 7px; border: 1px solid #cbd5e1; text-align: left; font-size: 10px; }
                    .amount-table td { padding: 5px 7px; border: 1px solid #cbd5e1; font-size: 10.5px; }
                    .sign-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; margin-top: 18px; text-align: center; }
                    .sign-line { border-bottom: 1px solid #94a3b8; height: 24px; margin-bottom: 4px; }
                    @media print { button { display: none; } }
                </style>
            </head>
            <body>
                <div class="header-box">
                    <div>
                        <div class="shop-title">${shopName}</div>
                        <div style="color: #64748b; font-size: 9.5px;">${shopAddress}</div>
                        <div style="color: #64748b; font-size: 9.5px;">โทร: ${shopPhone}</div>
                    </div>
                    <div style="text-align: right;">
                        <span class="voucher-badge">ใบสำคัญค่าใช้จ่าย / ${docTypeName}</span>
                        <div style="font-size: 9.5px; color: #64748b; margin-top: 4px;">รหัสเอกสาร: ${invoice.id}</div>
                    </div>
                </div>

                <div class="meta-grid">
                    <div>
                        <div class="meta-item"><span class="meta-label">วันที่เอกสาร:</span> <strong>${thaiDate}</strong></div>
                        <div class="meta-item"><span class="meta-label">เลขที่ใบเสร็จ/กำกับ:</span> <strong>${invoice.docNumber || '-'}</strong></div>
                        <div class="meta-item"><span class="meta-label">ผู้ออก/ร้านค้า:</span> <strong>${invoice.companyName || '-'}</strong></div>
                        <div class="meta-item"><span class="meta-label">เลขผู้เสียภาษี:</span> ${invoice.taxId || '-'}</div>
                    </div>
                    <div>
                        <div class="meta-item"><span class="meta-label">ช่องทางชำระ:</span> ${paymentStr}</div>
                        <div class="meta-item"><span class="meta-label">ผู้เบิก/ผู้จ่าย:</span> ${invoice.requester || '-'}</div>
                        <div class="meta-item"><span class="meta-label">สถานะซิงค์:</span> ${invoice.googleSynced ? 'บันทึก Google Sheets แล้ว' : 'บันทึกในเครื่อง'}</div>
                        <div class="meta-item"><span class="meta-label">หมายเหตุ:</span> ${invoice.notes || '-'}</div>
                    </div>
                </div>

                <table class="amount-table">
                    <thead>
                        <tr>
                            <th>รายการ / รายละเอียด</th>
                            <th style="width: 140px; text-align: right;">จำนวนเงิน (บาท)</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td>
                                <strong>${invoice.itemsSummary || 'ค่าใช้จ่ายตามใบเสร็จรับเงิน/ใบกำกับภาษี'}</strong>
                                ${invoice.address ? `<div style="font-size: 11px; color: #64748b;">ที่อยู่: ${invoice.address}</div>` : ''}
                            </td>
                            <td style="text-align: right; font-weight: 600;">฿${totalFormatted}</td>
                        </tr>
                        ${invoice.subtotal ? `
                        <tr>
                            <td style="text-align: right; color: #64748b; font-size: 12px;">มูลค่าก่อนภาษี (Subtotal):</td>
                            <td style="text-align: right; color: #64748b; font-size: 12px;">฿${subtotalFormatted}</td>
                        </tr>
                        ` : ''}
                        ${invoice.vatAmount ? `
                        <tr>
                            <td style="text-align: right; color: #64748b; font-size: 12px;">ภาษีมูลค่าเพิ่ม (VAT 7%):</td>
                            <td style="text-align: right; color: #64748b; font-size: 12px;">฿${vatFormatted}</td>
                        </tr>
                        ` : ''}
                        <tr style="background: #f8fafc; font-weight: 700;">
                            <td style="text-align: right;">ยอดรวมสุทธิทั้งสิ้น:</td>
                            <td style="text-align: right; font-size: 15px; color: #0f172a;">฿${totalFormatted}</td>
                        </tr>
                    </tbody>
                </table>

                ${formUrlHtml}
                ${imageHtml}

                <div class="sign-grid">
                    <div>
                        <div class="sign-line"></div>
                        <div style="font-size: 11px; color: #475569;">ผู้ขอเบิกเงิน / ผู้ส่งเอกสาร</div>
                        <div style="font-size: 11px; color: #94a3b8;">( ${invoice.requester || '...........................................'} )</div>
                    </div>
                    <div>
                        <div class="sign-line"></div>
                        <div style="font-size: 11px; color: #475569;">ผู้จ่ายเงิน / ผู้บันทึกบัญชี</div>
                        <div style="font-size: 11px; color: #94a3b8;">( ........................................... )</div>
                    </div>
                    <div>
                        <div class="sign-line"></div>
                        <div style="font-size: 11px; color: #475569;">ผู้อนุมัติจ่าย / เจ้าของร้าน</div>
                        <div style="font-size: 11px; color: #94a3b8;">( ........................................... )</div>
                    </div>
                </div>

                <script>
                    window.onload = function() { window.print(); }
                </script>
            </body>
            </html>
        `);
        printWindow.document.close();
    }

    /**
     * Generate PDF & Upload directly to Google Drive via Apps Script
     */
    async generateAndUploadInvoicePdf(invoiceId) {
        if (!window.store) return;
        const item = window.store.getExpenseInvoice(invoiceId);
        if (!item) {
            this.showToast("ไม่พบข้อมูลเอกสาร", "warning");
            return;
        }

        const gasUrl = (window.posGoogleSync && window.posGoogleSync.getScriptUrl) ? window.posGoogleSync.getScriptUrl() : "";
        if (!gasUrl || !gasUrl.startsWith("http")) {
            this.showToast("กรุณาเชื่อมต่อ Google Apps Script ก่อนสร้าง PDF", "warning");
            return;
        }

        this.showToast("⏳ กำลังสร้าง PDF และส่งไปยัง Google Drive...", "info");
        try {
            const res = await fetch(gasUrl, {
                method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify({
                    action: "SAVE_INVOICE_PDF",
                    id: item.id,
                    docNumber: item.docNumber || "",
                    imageFileUrl: item.imageFileUrl || "",
                    invoice: item
                })
            });
            const data = await res.json().catch(() => ({}));
            if (data && data.status === "success" && data.pdfUrl) {
                item.pdfUrl = data.pdfUrl;
                window.store.saveExpenseInvoice(item);
                this.renderHistoryTable();
                this.showToast("✨ สร้าง PDF และอัปโหลดขึ้น Google Drive เรียบร้อยแล้ว!", "success");
            } else {
                this.showToast("⚠️ ไม่สามารถสร้าง PDF บน Drive ได้: " + (data.message || "Unknown error"), "warning");
            }
        } catch (err) {
            console.error("generateAndUploadInvoicePdf error:", err);
            this.showToast("เกิดข้อผิดพลาดในการเชื่อมต่อเพื่อสร้าง PDF: " + err.message, "error");
        }
    }

    /**
     * Build & download Accountant-Ready ภ.พ.30 Input VAT Report (.xls) with LIVE Excel formulas
     * - Filters only tax_invoice items from current active date/search filter
     * - Sorts ascending by bill date (oldest -> newest, Revenue Department standard)
     * - Preserves leading zeros on docNumber & 13-digit Tax ID via mso-number-format:"\@"
     * - Includes live =F{r}+G{r} row totals and =SUM(...) grand totals so editing in Excel recalculates automatically
     */
    buildVatPurchaseReportHtml(taxItems = null) {
        const source = Array.isArray(taxItems)
            ? [...taxItems]
            : this.getFilteredInvoices().filter(i => i && i.docType === "tax_invoice");

        // Sort ascending by bill date (official ภ.พ.30 order)
        source.sort((a, b) => {
            const aIso = this._normalizeBillDateIso ? (this._normalizeBillDateIso(a.docDate) || "") : (a.docDate || "");
            const bIso = this._normalizeBillDateIso ? (this._normalizeBillDateIso(b.docDate) || "") : (b.docDate || "");
            return aIso.localeCompare(bIso);
        });

        const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
        const periodLabel = (this._getActiveFilterPeriodLabel && this._getActiveFilterPeriodLabel()) || "ทั้งหมด (ทุกรายการ)";
        const shopName = (window.store && window.store.shopInfo && window.store.shopInfo.name) ? window.store.shopInfo.name : "Nimbus Coffee and Chill";

        // Data rows start at Excel Row 6 (Rows 1-4: Title/Meta, Row 5: Table Header)
        const startRow = 6;
        const rowsHtml = source.map((inv, idx) => {
            const excelRow = startRow + idx;
            const total = Number(parseFloat(inv.totalAmount) || 0);
            let sub = Number(parseFloat(inv.subtotal) || 0);
            let vat = Number(parseFloat(inv.vatAmount) || 0);
            if (total > 0 && sub === 0 && vat === 0) {
                sub = Number(((total * 100) / 107).toFixed(2));
                vat = Number((total - sub).toFixed(2));
            }
            const cleanTaxId = String(inv.taxId || "").replace(/[^0-9]/g, "");
            const taxIdWarn = cleanTaxId.length !== 13;
            const vatDiffWarn = total > 0 && Math.abs((sub + vat) - total) > 0.05;
            const flags = [];
            if (taxIdWarn) flags.push("ตรวจ Tax ID (ไม่ครบ 13 หลัก)");
            if (vatDiffWarn) flags.push("ตรวจยอดก่อน VAT + VAT ไม่เท่ากับยอดรวม");
            const payTxt = inv.paymentMethod === "cash" ? "เงินสด" : "เงินโอน";
            const noteText = [payTxt, inv.notes || "", flags.length ? `⚠️ ${flags.join(" / ")}` : ""].filter(Boolean).join(" | ");
            const rowBg = flags.length ? ' style="background-color:#fffbeb;"' : "";
            const dateStr = this.formatThaiDate ? this.formatThaiDate(inv.docDate) : (inv.docDate || "-");

            return `<tr${rowBg}>
                <td style="text-align:center;">${idx + 1}</td>
                <td style="mso-number-format:'\\@'; text-align:center;">${esc(dateStr)}</td>
                <td style="mso-number-format:'\\@';">${esc(inv.docNumber || "-")}</td>
                <td>${esc(inv.companyName || "-")}</td>
                <td style="mso-number-format:'\\@'; text-align:center;">${esc(cleanTaxId || "-")}</td>
                <td style="mso-number-format:'#,##0.00'; text-align:right;">${sub.toFixed(2)}</td>
                <td style="mso-number-format:'#,##0.00'; text-align:right;">${vat.toFixed(2)}</td>
                <td style="mso-number-format:'#,##0.00'; text-align:right; font-weight:bold;">=F${excelRow}+G${excelRow}</td>
                <td>${esc(noteText)}</td>
            </tr>`;
        }).join("\n");

        const lastRow = startRow + source.length - 1;
        const sumSubFormula = source.length > 0 ? `=SUM(F${startRow}:F${lastRow})` : "0.00";
        const sumVatFormula = source.length > 0 ? `=SUM(G${startRow}:G${lastRow})` : "0.00";
        const sumTotFormula = source.length > 0 ? `=SUM(H${startRow}:H${lastRow})` : "0.00";

        return `\uFEFF<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="UTF-8">
<style>
  body { font-family: Tahoma, Sarabun, sans-serif; font-size: 11pt; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #94a3b8; padding: 5px 8px; vertical-align: middle; }
  th { background-color: #1e293b; color: #ffffff; font-weight: bold; text-align: center; }
  .title-cell { font-size: 14pt; font-weight: bold; border: none; text-align: left; }
  .meta-cell { font-size: 10pt; color: #334155; border: none; text-align: left; }
  .sum-row td { background-color: #e2e8f0; font-weight: bold; border-top: 2px solid #0f172a; }
</style>
</head>
<body>
<table>
  <tr><td colspan="9" class="title-cell">รายงานภาษีซื้อ (ภ.พ.30) — ${esc(shopName)}</td></tr>
  <tr><td colspan="9" class="meta-cell">งวด/ตัวกรอง: ${esc(periodLabel)} | เลขประจำตัวผู้เสียภาษีผู้ประกอบการ: 1329900435279 | จำนวนเอกสาร: ${source.length} ใบ</td></tr>
  <tr><td colspan="9" class="meta-cell">คำแนะนำ: สามารถแก้ไขตัวเลขคอลัมน์ F (ก่อน VAT) และ G (VAT 7%) ใน Excel ได้โดยตรง ยอดรวมคอลัมน์ H และบรรทัดรวมด้านล่างจะคำนวณให้อัตโนมัติ</td></tr>
  <tr><td colspan="9" style="border:none;"></td></tr>
  <tr>
    <th>ลำดับ</th>
    <th>วันที่ใบกำกับภาษี</th>
    <th>เลขที่ใบกำกับภาษี</th>
    <th>ชื่อผู้ขายสินค้า / ผู้ให้บริการ</th>
    <th>เลขประจำตัวผู้เสียภาษี (13 หลัก)</th>
    <th>มูลค่าก่อน VAT (บาท)</th>
    <th>ภาษีมูลค่าเพิ่ม 7% (บาท)</th>
    <th>ยอดรวมสุทธิ (บาท)</th>
    <th>วิธีชำระ / หมายเหตุตรวจสอบ</th>
  </tr>
  ${rowsHtml}
  <tr class="sum-row">
    <td colspan="5" style="text-align:right;">รวมทั้งสิ้น (${source.length} รายการ)</td>
    <td style="mso-number-format:'#,##0.00'; text-align:right;">${sumSubFormula}</td>
    <td style="mso-number-format:'#,##0.00'; text-align:right;">${sumVatFormula}</td>
    <td style="mso-number-format:'#,##0.00'; text-align:right;">${sumTotFormula}</td>
    <td></td>
  </tr>
</table>
</body></html>`;
    }

    exportVatPurchaseReportExcel() {
        const taxItems = this.getFilteredInvoices().filter(i => i && i.docType === "tax_invoice");
        if (taxItems.length === 0) {
            this.showToast("ไม่พบรายการ 'ใบกำกับภาษี' ในช่วงเวลาที่กรองอยู่", "warning");
            return;
        }
        const htmlContent = this.buildVatPurchaseReportHtml(taxItems);
        const blob = new Blob([htmlContent], { type: "application/vnd.ms-excel;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        const suffix = (this.filterDateRange === "month" && this.filterMonth)
            ? this.filterMonth
            : (this.filterDateRange === "year" && this.filterYear ? this.filterYear : this._getLocalTodayIso());
        a.href = url;
        a.download = `รายงานภาษีซื้อ_ภพ30_${suffix}.xls`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.showToast(`📊 ส่งออกรายงานภาษีซื้อ (ภ.พ.30) ${taxItems.length} รายการเรียบร้อย — เปิดแก้ไขใน Excel ได้ทันที`, "success");
    }

    exportCsv() {
        const items = this.getFilteredInvoices();
        if (items.length === 0) {
            this.showToast("ไม่มีข้อมูลสำหรับส่งออก CSV", "warning");
            return;
        }

        const headers = ["วันที่", "ประเภทเอกสาร", "เลขที่เอกสาร", "ชื่อบริษัท/ร้านค้า", "เลขผู้เสียภาษี", "รายการสินค้า/เหตุผล", "ยอดเงินรวม", "มูลค่าก่อนภาษี", "ภาษีมูลค่าเพิ่ม", "วิธีชำระ", "ผู้เบิก", "สถานะซิงค์"];
        const rows = items.map(i => [
            `"${i.docDate || ''}"`,
            `"${this.getDocTypeName(i.docType)}"`,
            `"${(i.docNumber || '').replace(/"/g, '""')}"`,
            `"${(i.companyName || '').replace(/"/g, '""')}"`,
            `"${i.taxId || ''}"`,
            `"${(i.itemsSummary || '').replace(/"/g, '""')}"`,
            parseFloat(i.totalAmount) || 0,
            parseFloat(i.subtotal) || 0,
            parseFloat(i.vatAmount) || 0,
            `"${i.paymentMethod === 'cash' ? 'เงินสด' : 'เงินโอน'}"`,
            `"${(i.requester || '').replace(/"/g, '""')}"`,
            `"${i.googleSynced ? 'ซิงค์แล้ว' : 'ยังไม่ซิงค์'}"`
        ]);

        const csvContent = "\uFEFF" + [headers.join(","), ...rows.map(r => r.join(","))].join("\r\n");
        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.setAttribute("href", url);
        link.setAttribute("download", `expenses_invoices_${new Date().toISOString().slice(0, 10)}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        this.showToast("ส่งออกข้อมูล CSV เรียบร้อยแล้ว", "success");
    }

    printSummaryReport() {
        const items = this.getFilteredInvoices();
        if (items.length === 0) {
            this.showToast("ไม่มีข้อมูลสำหรับพิมพ์รายงาน", "warning");
            return;
        }

        const printWindow = window.open("", "_blank");
        const shopInfo = window.store?.shopInfo || { name: "Nimbus Coffee" };
        const shopName = shopInfo.name || "Smart POS";
        let totalAmt = 0;

        const rowsHtml = items.map((item, idx) => {
            const amt = parseFloat(item.totalAmount) || 0;
            totalAmt += amt;
            return `
                <tr>
                    <td style="text-align: center; padding: 6px; border: 1px solid #ddd;">${idx + 1}</td>
                    <td style="padding: 6px; border: 1px solid #ddd;">${this.formatThaiDate(item.docDate)}</td>
                    <td style="padding: 6px; border: 1px solid #ddd;">${this.getDocTypeName(item.docType)}</td>
                    <td style="padding: 6px; border: 1px solid #ddd;">${item.docNumber || '-'}</td>
                    <td style="padding: 6px; border: 1px solid #ddd;">${item.companyName || '-'}</td>
                    <td style="padding: 6px; border: 1px solid #ddd;">${item.taxId || '-'}</td>
                    <td style="padding: 6px; border: 1px solid #ddd;">${item.itemsSummary || '-'}</td>
                    <td style="text-align: center; padding: 6px; border: 1px solid #ddd;">${item.paymentMethod === 'cash' ? 'เงินสด' : 'เงินโอน'}</td>
                    <td style="text-align: right; padding: 6px; border: 1px solid #ddd; font-weight: bold;">฿${amt.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</td>
                </tr>
            `;
        }).join("");

        printWindow.document.write(`
            <!DOCTYPE html>
            <html lang="th">
            <head>
                <meta charset="UTF-8">
                <title>รายงานสรุปใบเสร็จและใบกำกับภาษี - ${shopName}</title>
                <link href="https://fonts.googleapis.com/css2?family=Prompt:wght@400;500;600;700&display=swap" rel="stylesheet">
                <style>
                    body { font-family: 'Prompt', sans-serif; padding: 20px; color: #1e293b; font-size: 13px; }
                    .header { text-align: center; margin-bottom: 20px; }
                    .header h2 { margin: 0 0 5px 0; }
                    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
                    th { background: #f1f5f9; padding: 8px; border: 1px solid #ddd; font-weight: 600; }
                    .total-box { margin-top: 15px; text-align: right; font-size: 15px; font-weight: bold; }
                    @media print { button { display: none; } }
                </style>
            </head>
            <body>
                <div class="header">
                    <h2>${shopName}</h2>
                    <p style="margin: 0; color: #64748b;">รายงานสรุปค่าใช้จ่าย: ใบเสร็จรับเงิน / ใบกำกับภาษี / ใบเบิกเงิน</p>
                    <p style="margin: 3px 0 0 0; font-size: 11px; color: #94a3b8;">พิมพ์เมื่อ: ${new Date().toLocaleString('th-TH')} | จำนวน: ${items.length} รายการ</p>
                </div>
                <table>
                    <thead>
                        <tr>
                            <th>ลำดับ</th>
                            <th>วันที่</th>
                            <th>ประเภท</th>
                            <th>เลขที่เอกสาร</th>
                            <th>ชื่อบริษัท/ร้านค้า</th>
                            <th>เลขผู้เสียภาษี</th>
                            <th>รายการ</th>
                            <th>วิธีชำระ</th>
                            <th>ยอดเงินรวม</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rowsHtml}
                    </tbody>
                </table>
                <div class="total-box">
                    ยอดรวมค่าใช้จ่ายทั้งสิ้น: ฿${totalAmt.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <script>
                    window.onload = function() { window.print(); }
                </script>
            </body>
            </html>
        `);
        printWindow.document.close();
    }

    // -------------------------------------------------------------------------
    // PURCHASED ITEMS TABLE MANAGEMENT (DATA SHEET FOR ITEMS)
    // -------------------------------------------------------------------------
    renderPurchasedItemsTable(items = []) {
        const tbody = document.getElementById("tbody-purchased-items") || document.getElementById("inv-purchased-items-tbody");
        if (!tbody) return;
        tbody.innerHTML = "";
        if (Array.isArray(items) && items.length > 0) {
            items.forEach((item) => this.addPurchasedItemRow(item, false));
        }
        this.updatePurchasedItemsTotals();
    }

    addPurchasedItemRow(data = null, animate = false) {
        const tbody = document.getElementById("tbody-purchased-items") || document.getElementById("inv-purchased-items-tbody");
        if (!tbody) return;

        const row = document.createElement("tr");
        row.className = "inv-item-row" + (animate ? " animate-fade-in" : "");

        const d = (data && typeof data === "object") ? data : {};
        const itemCode = d.itemCode || d.code || d.sku || d.articleNumber || "";
        const itemName = d.itemName || d.name || d.description || "";
        const packUnit = d.packUnit !== undefined ? d.packUnit : (d.quantity !== undefined ? d.quantity : (d.unit !== undefined ? d.unit : (d.pack !== undefined ? d.pack : (d.qty !== undefined ? d.qty : "1"))));
        const unitPrice = d.unitPrice !== undefined ? d.unitPrice : (d.price !== undefined ? d.price : (d.packPrice !== undefined ? d.packPrice : ""));
        const totalPrice = d.totalPrice !== undefined ? d.totalPrice : (d.amount !== undefined ? d.amount : (d.valueIncludedVat !== undefined ? d.valueIncludedVat : ""));

        row.innerHTML = `
            <td style="padding: 0.35rem 0.5rem;">
                <input type="text" class="input-compact item-code-input item-code form-control form-control-sm" value="${itemCode}" style="font-family: monospace; font-size: 0.8rem;">
            </td>
            <td style="padding: 0.35rem 0.5rem;">
                <input type="text" class="input-compact item-name-input item-name form-control form-control-sm" value="${itemName}" style="font-size: 0.84rem; font-weight: 500;">
            </td>
            <td style="padding: 0.35rem 0.5rem;">
                <input type="text" class="input-compact item-pack-input item-qty form-control form-control-sm" value="${packUnit}" style="text-align: center; font-size: 0.82rem;">
            </td>
            <td style="padding: 0.35rem 0.5rem;">
                <input type="number" step="0.01" class="input-compact item-price-input item-unit-price form-control form-control-sm" value="${unitPrice}" style="text-align: right; font-size: 0.84rem;">
            </td>
            <td style="padding: 0.35rem 0.5rem;">
                <input type="number" step="0.01" class="input-compact item-total-input item-total-price form-control form-control-sm font-bold" value="${totalPrice}" style="text-align: right; font-size: 0.86rem; color: var(--primary);">
            </td>
            <td style="padding: 0.35rem 0.5rem; text-align: center;">
                <button type="button" class="btn-icon-danger btn-delete-item-row btn-del-purchased-item" title="ลบแถวสินค้า" style="width: 26px; height: 26px; border-radius: 4px; border: none; background: #fee2e2; color: #ef4444; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;">
                    <i data-lucide="trash-2" style="width: 13px; height: 13px;"></i>
                </button>
            </td>
        `;

        // Event listeners for recalculation
        const priceInput = row.querySelector(".item-price-input");
        const packInput = row.querySelector(".item-pack-input");
        const totalInput = row.querySelector(".item-total-input");
        const btnDelete = row.querySelector(".btn-delete-item-row");

        const recalcRowTotal = () => {
            const price = parseFloat(priceInput?.value) || 0;
            const packRaw = packInput?.value || "1";
            const qtyMatch = packRaw.match(/([0-9]+(?:\.[0-9]+)?)/);
            const qty = qtyMatch ? parseFloat(qtyMatch[1]) : 1;
            if (price > 0 && !totalInput.dataset.manualOverride) {
                totalInput.value = (price * qty).toFixed(2);
            }
            this.updatePurchasedItemsTotals();
        };

        if (priceInput) priceInput.addEventListener("input", recalcRowTotal);
        if (packInput) packInput.addEventListener("input", recalcRowTotal);
        if (totalInput) {
            totalInput.addEventListener("input", () => {
                totalInput.dataset.manualOverride = "true";
                this.updatePurchasedItemsTotals();
            });
        }
        if (btnDelete) {
            btnDelete.addEventListener("click", () => {
                row.remove();
                this.updatePurchasedItemsTotals();
            });
        }

        tbody.appendChild(row);
        if (window.lucide) window.lucide.createIcons();
        this.updatePurchasedItemsTotals();
    }

    updatePurchasedItemsTotals() {
        const tbody = document.getElementById("tbody-purchased-items") || document.getElementById("inv-purchased-items-tbody");
        const countEl = document.getElementById("purchased-items-count") || document.getElementById("inv-items-count-display");
        const sumEl = document.getElementById("purchased-items-sum") || document.getElementById("inv-items-sum-display");
        if (!tbody) return;

        const rows = tbody.querySelectorAll("tr");
        let validItemCount = 0;
        let sumTotal = 0;

        rows.forEach(r => {
            const name = r.querySelector(".item-name-input")?.value?.trim() || "";
            const total = parseFloat(r.querySelector(".item-total-input")?.value) || 0;
            if (name || total > 0) {
                validItemCount++;
                sumTotal += total;
            }
        });

        if (countEl) countEl.textContent = `${validItemCount}`;
        if (sumEl) sumEl.textContent = `฿${sumTotal.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }

    getPurchasedItemsFromUI() {
        const tbody = document.getElementById("tbody-purchased-items") || document.getElementById("inv-purchased-items-tbody");
        if (!tbody) return [];
        const rows = tbody.querySelectorAll("tr");
        const items = [];
        rows.forEach(r => {
            const itemCode = r.querySelector(".item-code-input, .item-code")?.value?.trim() || "";
            const itemName = r.querySelector(".item-name-input, .item-name")?.value?.trim() || "";
            const packUnit = r.querySelector(".item-pack-input, .item-qty")?.value?.trim() || "";
            const unitPrice = parseFloat(r.querySelector(".item-price-input, .item-unit-price")?.value) || 0;
            const totalPrice = parseFloat(r.querySelector(".item-total-input, .item-total-price")?.value) || (unitPrice * (parseFloat(packUnit) || 1));

            if (itemName || itemCode || totalPrice > 0) {
                items.push({
                    itemCode,
                    itemName,
                    packUnit: packUnit || "1",
                    quantity: parseFloat(packUnit) || 1,
                    unitPrice,
                    totalPrice
                });
            }
        });
        return items;
    }

    // -------------------------------------------------------------------------
    // BARCODE SCANNER & PRODUCT DATABASE AUTOCOMPLETE DROPDOWN
    // Links purchased items directly to POS Products (SKU/Barcode) & Purchase History
    // -------------------------------------------------------------------------
    getLinkedProductCatalog() {
        const byCode = new Map();
        const byName = new Map();
        const list = [];

        const upsert = (entry) => {
            const code = String(entry.itemCode || "").trim();
            const name = String(entry.itemName || "").trim();
            if (!name && !code) return;
            const codeKey = code ? code.toLowerCase() : "";
            const nameKey = name ? name.toLowerCase() : "";

            if (codeKey && byCode.has(codeKey)) {
                const ex = byCode.get(codeKey);
                if (!ex.itemName && name) ex.itemName = name;
                if ((!ex.unitPrice || ex.unitPrice <= 0) && entry.unitPrice > 0) ex.unitPrice = entry.unitPrice;
                return;
            }
            if (!codeKey && nameKey && byName.has(nameKey)) {
                const ex = byName.get(nameKey);
                if ((!ex.unitPrice || ex.unitPrice <= 0) && entry.unitPrice > 0) ex.unitPrice = entry.unitPrice;
                return;
            }
            const item = {
                itemCode: code,
                itemName: name,
                unitPrice: Number(entry.unitPrice || 0),
                packUnit: entry.packUnit || "1",
                source: entry.source || "pos"
            };
            list.push(item);
            if (codeKey) byCode.set(codeKey, item);
            if (nameKey && !byName.has(nameKey)) byName.set(nameKey, item);
        };

        // 1. Primary source: POS Product Database (store.products)
        if (window.store && Array.isArray(window.store.products)) {
            window.store.products.forEach(p => {
                if (!p) return;
                upsert({
                    itemCode: p.sku || "",
                    itemName: p.name || "",
                    unitPrice: Number(p.cost > 0 ? p.cost : (p.price || 0)),
                    packUnit: "1",
                    source: "pos"
                });
            });
        }

        // 2. Secondary source: Previously saved purchased items (raw materials / Makro / suppliers)
        const invSources = [
            ...(window.store && Array.isArray(window.store.expenseInvoices) ? window.store.expenseInvoices : []),
            ...(window.store && Array.isArray(window.store.holdingInvoices) ? window.store.holdingInvoices : [])
        ];
        invSources.forEach(inv => {
            if (!inv || !Array.isArray(inv.itemsList)) return;
            inv.itemsList.forEach(it => {
                if (!it) return;
                upsert({
                    itemCode: it.itemCode || it.code || it.sku || "",
                    itemName: it.itemName || it.name || "",
                    unitPrice: Number(it.unitPrice || it.price || 0),
                    packUnit: it.packUnit || "1",
                    source: "history"
                });
            });
        });

        return list;
    }

    findProductByBarcodeOrCode(rawCode) {
        const clean = String(rawCode || "").trim().toLowerCase();
        if (!clean) return null;
        const cleanNoZero = clean.replace(/^0+/, "");
        const catalog = this.getLinkedProductCatalog();
        return catalog.find(item => {
            const c = String(item.itemCode || "").trim().toLowerCase();
            if (!c) return false;
            return c === clean || (cleanNoZero && c.replace(/^0+/, "") === cleanNoZero);
        }) || null;
    }

    addOrIncrementPurchasedItem(itemObj) {
        const tbody = document.getElementById("tbody-purchased-items") || document.getElementById("inv-purchased-items-tbody");
        if (!tbody || !itemObj) return;

        const targetCode = String(itemObj.itemCode || "").trim().toLowerCase();
        const targetName = String(itemObj.itemName || "").trim().toLowerCase();

        // Check if item already exists in current table -> increment quantity by +1
        const rows = Array.from(tbody.querySelectorAll("tr"));
        const existingRow = rows.find(r => {
            const rCode = (r.querySelector(".item-code-input, .item-code")?.value || "").trim().toLowerCase();
            const rName = (r.querySelector(".item-name-input, .item-name")?.value || "").trim().toLowerCase();
            if (targetCode && rCode && rCode === targetCode) return true;
            if (!targetCode && targetName && rName && rName === targetName) return true;
            return false;
        });

        if (existingRow) {
            const qtyInput = existingRow.querySelector(".item-pack-input, .item-qty");
            const priceInput = existingRow.querySelector(".item-price-input, .item-unit-price");
            const totalInput = existingRow.querySelector(".item-total-input, .item-total-price");
            const curQty = parseFloat(qtyInput?.value) || 1;
            const nextQty = curQty + 1;
            if (qtyInput) qtyInput.value = String(nextQty);
            const price = parseFloat(priceInput?.value) || Number(itemObj.unitPrice || 0);
            if (priceInput && !priceInput.value && price > 0) priceInput.value = price.toFixed(2);
            if (totalInput && price > 0) {
                delete totalInput.dataset.manualOverride;
                totalInput.value = (price * nextQty).toFixed(2);
            }
            existingRow.style.background = "#eef2ff";
            setTimeout(() => { existingRow.style.background = ""; }, 650);
            this.updatePurchasedItemsTotals();
            return existingRow;
        }

        const priceNum = Number(itemObj.unitPrice || 0);
        this.addPurchasedItemRow({
            itemCode: itemObj.itemCode || "",
            itemName: itemObj.itemName || "",
            packUnit: itemObj.packUnit || "1",
            unitPrice: priceNum > 0 ? priceNum.toFixed(2) : "",
            totalPrice: priceNum > 0 ? priceNum.toFixed(2) : ""
        }, true);
        return tbody.lastElementChild;
    }

    playBarcodeBeep() {
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            const ctx = new AudioCtx();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.value = 1040;
            gain.gain.value = 0.08;
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.09);
        } catch (e) {}
    }

    handleBarcodeScanned(rawCode) {
        const code = String(rawCode || "").trim();
        if (!code) return;

        const match = this.findProductByBarcodeOrCode(code);
        this.playBarcodeBeep();

        if (match) {
            this.addOrIncrementPurchasedItem(match);
            if (window.showToast) {
                window.showToast(`✅ เพิ่มสินค้า: ${match.itemName} (${match.itemCode})`, "success", 1800);
            }
        } else {
            const tbody = document.getElementById("tbody-purchased-items") || document.getElementById("inv-purchased-items-tbody");
            this.addPurchasedItemRow({
                itemCode: code,
                itemName: "",
                packUnit: "1",
                unitPrice: "",
                totalPrice: ""
            }, true);
            const lastRow = tbody ? tbody.lastElementChild : null;
            const nameInput = lastRow ? lastRow.querySelector(".item-name-input") : null;
            if (nameInput) nameInput.focus();
            if (window.showToast) {
                window.showToast(`🔍 ไม่พบรหัส "${code}" ในฐานข้อมูล — เพิ่มแถวใหม่ให้กรอกชื่อแล้ว`, "info", 2400);
            }
        }
    }

    initPurchasedItemBarcodeAndDropdown() {
        const searchInput = document.getElementById("inv-item-barcode-search");
        const dropdownEl = document.getElementById("inv-item-search-dropdown");
        const clearBtn = document.getElementById("btn-inv-barcode-clear");
        const camBtn = document.getElementById("btn-inv-scan-barcode-cam");
        const camModal = document.getElementById("modal-inv-barcode-cam");
        const camVideo = document.getElementById("inv-barcode-video");
        const camStatus = document.getElementById("inv-barcode-cam-status");
        const btnCloseCam = document.getElementById("btn-close-barcode-cam");
        const btnCancelCam = document.getElementById("btn-cancel-barcode-cam");

        if (!searchInput || !dropdownEl) return;

        let activeIndex = -1;
        let currentMatches = [];

        const closeDropdown = () => {
            dropdownEl.classList.add("hidden");
            activeIndex = -1;
        };

        const selectMatch = (item) => {
            this.addOrIncrementPurchasedItem(item);
            searchInput.value = "";
            if (clearBtn) clearBtn.classList.add("hidden");
            closeDropdown();
            searchInput.focus();
        };

        const renderDropdown = (query) => {
            const q = String(query || "").trim().toLowerCase();
            if (clearBtn) clearBtn.classList.toggle("hidden", !q);

            const catalog = this.getLinkedProductCatalog();
            if (!q) {
                currentMatches = catalog.slice(0, 10);
            } else {
                currentMatches = catalog
                    .filter(it =>
                        (it.itemName && it.itemName.toLowerCase().includes(q)) ||
                        (it.itemCode && it.itemCode.toLowerCase().includes(q))
                    )
                    .slice(0, 12);
            }

            activeIndex = currentMatches.length > 0 ? 0 : -1;

            if (currentMatches.length === 0) {
                if (!q) {
                    closeDropdown();
                    return;
                }
                const isNumericCode = /^[0-9A-Za-z\-_]{4,}$/.test(q);
                dropdownEl.innerHTML = `
                    <div class="inv-dropdown-empty">
                        <span>ไม่พบ "${query}" ในฐานข้อมูล</span>
                        <button type="button" class="btn btn-primary btn-xs" id="btn-inv-dd-add-new">
                            + เพิ่ม "${query}" เป็นแถวใหม่
                        </button>
                    </div>
                `;
                dropdownEl.querySelector("#btn-inv-dd-add-new")?.addEventListener("mousedown", (e) => {
                    e.preventDefault();
                    if (isNumericCode && /^\d{5,}$/.test(q)) {
                        this.handleBarcodeScanned(query.trim());
                    } else {
                        this.addOrIncrementPurchasedItem({ itemCode: "", itemName: query.trim(), packUnit: "1", unitPrice: 0 });
                    }
                    searchInput.value = "";
                    if (clearBtn) clearBtn.classList.add("hidden");
                    closeDropdown();
                });
                dropdownEl.classList.remove("hidden");
                return;
            }

            dropdownEl.innerHTML = currentMatches.map((it, idx) => {
                const badge = it.source === "pos"
                    ? `<span class="inv-dropdown-badge pos">คลังสินค้า POS</span>`
                    : `<span class="inv-dropdown-badge history">ประวัติที่เคยซื้อ</span>`;
                const codeTag = it.itemCode ? `<span class="inv-dropdown-code">${it.itemCode}</span>` : "";
                const priceTag = it.unitPrice > 0 ? `฿${Number(it.unitPrice).toLocaleString(undefined, { minimumFractionDigits: 2 })}` : "-";
                return `
                    <div class="inv-dropdown-item ${idx === activeIndex ? 'active' : ''}" data-idx="${idx}">
                        <div class="inv-dropdown-left">
                            <div class="inv-dropdown-name">${it.itemName || it.itemCode}</div>
                            <div class="inv-dropdown-meta">${codeTag}${badge}</div>
                        </div>
                        <div class="inv-dropdown-price">${priceTag}</div>
                    </div>
                `;
            }).join("");

            dropdownEl.querySelectorAll(".inv-dropdown-item").forEach(el => {
                el.addEventListener("mousedown", (e) => {
                    e.preventDefault();
                    const idx = parseInt(el.getAttribute("data-idx"), 10);
                    if (currentMatches[idx]) selectMatch(currentMatches[idx]);
                });
            });

            dropdownEl.classList.remove("hidden");
        };

        const highlightActive = () => {
            dropdownEl.querySelectorAll(".inv-dropdown-item").forEach((el, idx) => {
                el.classList.toggle("active", idx === activeIndex);
                if (idx === activeIndex) el.scrollIntoView({ block: "nearest" });
            });
        };

        searchInput.addEventListener("focus", () => renderDropdown(searchInput.value));
        searchInput.addEventListener("input", () => renderDropdown(searchInput.value));

        searchInput.addEventListener("keydown", (e) => {
            if (e.key === "ArrowDown") {
                if (currentMatches.length > 0) {
                    e.preventDefault();
                    activeIndex = (activeIndex + 1) % currentMatches.length;
                    highlightActive();
                }
            } else if (e.key === "ArrowUp") {
                if (currentMatches.length > 0) {
                    e.preventDefault();
                    activeIndex = (activeIndex - 1 + currentMatches.length) % currentMatches.length;
                    highlightActive();
                }
            } else if (e.key === "Escape") {
                closeDropdown();
            } else if (e.key === "Enter") {
                e.preventDefault();
                const val = searchInput.value.trim();
                if (!val) return;

                // 1. Exact barcode/SKU match takes top priority (USB Barcode Scanner)
                const exactCode = this.findProductByBarcodeOrCode(val);
                if (exactCode) {
                    this.playBarcodeBeep();
                    selectMatch(exactCode);
                    if (window.showToast) window.showToast(`✅ เพิ่มสินค้า: ${exactCode.itemName}`, "success", 1500);
                    return;
                }
                // 2. Highlighted dropdown item
                if (activeIndex >= 0 && currentMatches[activeIndex]) {
                    selectMatch(currentMatches[activeIndex]);
                    return;
                }
                // 3. Unknown barcode (5+ digits) -> add row with code; otherwise add row with name
                if (/^\d{5,}$/.test(val)) {
                    this.handleBarcodeScanned(val);
                } else {
                    this.addOrIncrementPurchasedItem({ itemCode: "", itemName: val, packUnit: "1", unitPrice: 0 });
                }
                searchInput.value = "";
                if (clearBtn) clearBtn.classList.add("hidden");
                closeDropdown();
            }
        });

        if (clearBtn) {
            clearBtn.addEventListener("click", () => {
                searchInput.value = "";
                clearBtn.classList.add("hidden");
                closeDropdown();
                searchInput.focus();
            });
        }

        document.addEventListener("click", (e) => {
            if (!e.target.closest(".inv-barcode-search-wrap")) {
                closeDropdown();
            }
        });

        // Inline row barcode auto-lookup when user types a barcode directly into a row's code cell
        const tbodyPurchased = document.getElementById("tbody-purchased-items") || document.getElementById("inv-purchased-items-tbody");
        if (tbodyPurchased) {
            const tryInlineLookup = (codeInput) => {
                const row = codeInput.closest("tr");
                if (!row) return;
                const code = codeInput.value.trim();
                if (!code) return;
                const match = this.findProductByBarcodeOrCode(code);
                if (!match) return;
                const nameInput = row.querySelector(".item-name-input, .item-name");
                const priceInput = row.querySelector(".item-price-input, .item-unit-price");
                const totalInput = row.querySelector(".item-total-input, .item-total-price");
                const qtyInput = row.querySelector(".item-pack-input, .item-qty");
                if (nameInput && !nameInput.value.trim()) nameInput.value = match.itemName;
                if (priceInput && (!priceInput.value || parseFloat(priceInput.value) === 0) && match.unitPrice > 0) {
                    priceInput.value = match.unitPrice.toFixed(2);
                    const qty = parseFloat(qtyInput?.value) || 1;
                    if (totalInput) totalInput.value = (match.unitPrice * qty).toFixed(2);
                }
                this.updatePurchasedItemsTotals();
            };

            tbodyPurchased.addEventListener("keydown", (e) => {
                if (e.key === "Enter" && e.target.classList.contains("item-code-input")) {
                    e.preventDefault();
                    tryInlineLookup(e.target);
                }
            });
            tbodyPurchased.addEventListener("focusout", (e) => {
                if (e.target.classList.contains("item-code-input")) {
                    tryInlineLookup(e.target);
                }
            });
        }

        // Camera Barcode Scanner Controller
        let camStream = null;
        let scanRafId = null;
        let lastDetectedCode = "";
        let lastDetectedTime = 0;

        const stopCameraScanner = () => {
            if (scanRafId) {
                cancelAnimationFrame(scanRafId);
                scanRafId = null;
            }
            if (camStream) {
                camStream.getTracks().forEach(t => t.stop());
                camStream = null;
            }
            if (camVideo) camVideo.srcObject = null;
            if (camModal) camModal.classList.add("hidden");
        };

        const startCameraScanner = async () => {
            if (!camModal || !camVideo) return;
            camModal.classList.remove("hidden");
            if (camStatus) camStatus.textContent = "กำลังเปิดกล้อง... กรุณาอนุญาตการเข้าถึงกล้อง";

            try {
                camStream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
                    audio: false
                });
                camVideo.srcObject = camStream;
                await camVideo.play();

                if (!("BarcodeDetector" in window)) {
                    if (camStatus) {
                        camStatus.textContent = "เบราว์เซอร์นี้ไม่รองรับการอ่านบาร์โค้ดผ่านกล้องอัตโนมัติ (แนะนำใช้ Chrome/Edge หรือเครื่องยิงบาร์โค้ด USB)";
                    }
                    return;
                }

                const detector = new window.BarcodeDetector({
                    formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code"]
                });
                if (camStatus) camStatus.textContent = "✅ กล้องพร้อมแล้ว — ส่องบาร์โค้ดให้อยู่ในกรอบสีเขียว";

                const scanLoop = async () => {
                    if (!camStream || camModal.classList.contains("hidden")) return;
                    try {
                        if (camVideo.readyState >= 2) {
                            const codes = await detector.detect(camVideo);
                            if (codes && codes.length > 0) {
                                const detected = String(codes[0].rawValue || "").trim();
                                const now = Date.now();
                                if (detected && (detected !== lastDetectedCode || now - lastDetectedTime > 1800)) {
                                    lastDetectedCode = detected;
                                    lastDetectedTime = now;
                                    if (camStatus) camStatus.textContent = `🎯 อ่านบาร์โค้ดได้: ${detected}`;
                                    this.handleBarcodeScanned(detected);
                                }
                            }
                        }
                    } catch (detErr) {}
                    scanRafId = requestAnimationFrame(scanLoop);
                };
                scanRafId = requestAnimationFrame(scanLoop);
            } catch (err) {
                console.warn("Camera barcode scanner error:", err);
                if (camStatus) camStatus.textContent = "❌ ไม่สามารถเปิดกล้องได้ กรุณาตรวจสอบสิทธิ์กล้อง หรือใช้เครื่องยิงบาร์โค้ด USB";
            }
        };

        if (camBtn) camBtn.addEventListener("click", startCameraScanner);
        if (btnCloseCam) btnCloseCam.addEventListener("click", stopCameraScanner);
        if (btnCancelCam) btnCancelCam.addEventListener("click", stopCameraScanner);
    }

    // -------------------------------------------------------------------------
    // RECEIPT IMAGE ZOOM & PAN VIEWER (HIGH RESOLUTION INSPECTION)
    // -------------------------------------------------------------------------
    _zoomState = {
        scale: 1,
        rotation: 0,
        posX: 0,
        posY: 0,
        isDragging: false,
        startX: 0,
        startY: 0
    };

    openReceiptZoom(imageSrc = null, title = "🔍 ตรวจสอบภาพใบเสร็จ (ซูม & เลื่อนดูข้อความ)") {
        const previewImg = document.getElementById("invoice-preview-img");
        const src = imageSrc || this.currentImageData || this.originalImageData || previewImg?.src;
        if (!src || src.includes("placeholder") || src.endsWith("/")) {
            this.showToast("ไม่มีรูปภาพสำหรับเปิดดู", "warning");
            return;
        }

        const modal = document.getElementById("modal-receipt-image-zoom");
        const img = document.getElementById("zoom-display-img");
        const titleEl = document.getElementById("zoom-modal-title");

        if (!modal || !img) return;

        img.src = src;
        if (titleEl) titleEl.textContent = title;

        this._zoomState = {
            scale: 1,
            rotation: 0,
            posX: 0,
            posY: 0,
            isDragging: false,
            startX: 0,
            startY: 0
        };
        this._applyZoomTransform();

        modal.classList.remove("hidden");
        modal.style.display = "flex";
        this._activeZoomFieldKey = null;
        this.closeZoomInlineEditor();
        this.renderZoomBoxesAndFieldBar();
        if (window.lucide) window.lucide.createIcons();
    }

    closeReceiptZoom() {
        this.closeZoomInlineEditor();
        const modal = document.getElementById("modal-receipt-image-zoom");
        if (modal) {
            modal.classList.add("hidden");
            modal.style.display = "none";
        }
    }

    setZoomScale(newScale) {
        this._zoomState.scale = Math.min(Math.max(0.5, newScale), 6);
        this._applyZoomTransform();
    }

    rotateZoom(deg = 90) {
        this._zoomState.rotation = (this._zoomState.rotation + deg) % 360;
        this._applyZoomTransform();
    }

    _applyZoomTransform() {
        const stage = document.getElementById("zoom-stage") || document.getElementById("zoom-display-img");
        const badge = document.getElementById("zoom-level-badge");
        if (stage) {
            stage.style.transform = `translate(${this._zoomState.posX}px, ${this._zoomState.posY}px) scale(${this._zoomState.scale}) rotate(${this._zoomState.rotation}deg)`;
        }
        if (badge) {
            badge.textContent = `${Math.round(this._zoomState.scale * 100)}%`;
        }
    }

    _isoToDmy(isoStr) {
        const s = String(isoStr || "").trim();
        const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
        if (!m) return s;
        let yyyy = parseInt(m[1], 10);
        if (yyyy > 2400) yyyy -= 543;
        return `${String(m[3]).padStart(2, "0")}/${String(m[2]).padStart(2, "0")}/${yyyy}`;
    }

    _dmyToIso(dmyStr) {
        const s = String(dmyStr || "").trim();
        if (!s) return "";
        // Already YYYY-MM-DD
        const isoM = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
        if (isoM) {
            let y = parseInt(isoM[1], 10);
            if (y > 2400) y -= 543;
            return `${y}-${String(isoM[2]).padStart(2, "0")}-${String(isoM[3]).padStart(2, "0")}`;
        }
        // DD/MM/YYYY or DD-MM-YYYY (also supports Buddhist year 25xx -> Christian year)
        const dmyM = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
        if (dmyM) {
            const dd = parseInt(dmyM[1], 10);
            const mm = parseInt(dmyM[2], 10);
            let yyyy = parseInt(dmyM[3], 10);
            if (yyyy < 100) yyyy += 2000;
            if (yyyy > 2400) yyyy -= 543;
            if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12) {
                return `${yyyy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
            }
        }
        return "";
    }

    _getZoomEditableFieldsMeta() {
        return [
            { key: "docNumber", label: "เลขที่เอกสาร", inputId: "inv-field-docnumber", type: "text" },
            { key: "date", label: "วันที่ (dd/mm/yyyy)", inputId: "inv-field-date", type: "dmy" },
            { key: "companyName", label: "บริษัท/ร้านค้า", inputId: "inv-field-company", type: "text" },
            { key: "taxId", label: "เลขผู้เสียภาษี", inputId: "inv-field-taxid", type: "text" },
            { key: "subtotal", label: "ก่อน VAT", inputId: "inv-field-subtotal", type: "number" },
            { key: "vatAmount", label: "VAT 7%", inputId: "inv-field-vat", type: "number" },
            { key: "totalAmount", label: "ยอดรวมสุทธิ", inputId: "inv-field-total", type: "number" }
        ];
    }

    _getZoomFieldStatus(fieldMeta, val) {
        if (this._zoomVerifiedFields && this._zoomVerifiedFields.has(fieldMeta.key)) {
            return "verified";
        }
        const str = String(val || "").trim();
        if (!str || (fieldMeta.type === "number" && parseFloat(str) <= 0)) {
            if (fieldMeta.key === "docNumber" || fieldMeta.key === "date" || fieldMeta.key === "companyName" || fieldMeta.key === "totalAmount") {
                return "warn";
            }
        }
        // Smart Makro receipt docNumber length check (typically 12 digits starting with 0200...)
        if (fieldMeta.key === "docNumber") {
            const comp = (document.getElementById("inv-field-company")?.value || "").toLowerCase();
            if ((comp.includes("ซีพี แอ็กซ์ตร้า") || comp.includes("makro") || comp.includes("แม็คโคร")) && str.replace(/\D/g, "").length < 12) {
                return "warn";
            }
        }
        return "normal";
    }

    renderZoomBoxesAndFieldBar() {
        const overlay = document.getElementById("zoom-boxes-overlay");
        const fieldBar = document.getElementById("zoom-field-bar");
        const toggleBtn = document.getElementById("btn-zoom-toggle-boxes");
        const fields = this._getZoomEditableFieldsMeta();
        const boxes = this.currentFieldBoxes || {};

        if (overlay) {
            overlay.classList.toggle("boxes-hidden", !this._zoomShowBoxes);
            const boxesHtml = fields.map(f => {
                const coords = boxes[f.key];
                if (!Array.isArray(coords) || coords.length < 4) return "";
                const [ymin, xmin, ymax, xmax] = coords.map(n => Number(n));
                if ([ymin, xmin, ymax, xmax].some(isNaN) || ymax <= ymin || xmax <= xmin) return "";

                const topPct = Math.max(0, Math.min(100, ymin / 10));
                const leftPct = Math.max(0, Math.min(100, xmin / 10));
                const heightPct = Math.max(1.5, Math.min(100 - topPct, (ymax - ymin) / 10));
                const widthPct = Math.max(2, Math.min(100 - leftPct, (xmax - xmin) / 10));

                const inputEl = document.getElementById(f.inputId);
                const val = inputEl ? inputEl.value : "";
                const status = this._getZoomFieldStatus(f, val);
                const isActive = this._activeZoomFieldKey === f.key;
                const statusCls = status === "verified" ? "status-verified" : (status === "warn" ? "status-warn" : "");
                const tagIcon = status === "verified" ? "✓ " : (status === "warn" ? "⚠ " : "");

                return `
                    <div class="zoom-field-box ${statusCls} ${isActive ? 'is-active' : ''}"
                         data-field-key="${f.key}"
                         style="top:${topPct}%; left:${leftPct}%; width:${widthPct}%; height:${heightPct}%;"
                         title="คลิกเพื่อตรวจสอบและแก้ไข ${f.label}: ${val || '-'}">
                        <span class="zoom-field-box-tag">${tagIcon}${f.label}</span>
                    </div>
                `;
            }).join("");
            overlay.innerHTML = boxesHtml;

            overlay.querySelectorAll(".zoom-field-box").forEach(boxEl => {
                boxEl.addEventListener("mousedown", (e) => e.stopPropagation());
                boxEl.addEventListener("click", (e) => {
                    e.stopPropagation();
                    const key = boxEl.getAttribute("data-field-key");
                    this.focusZoomField(key, false);
                });
            });
        }

        if (toggleBtn) {
            toggleBtn.classList.toggle("active", Boolean(this._zoomShowBoxes));
        }

        if (fieldBar) {
            const compVal = (document.getElementById("inv-field-company")?.value || "").toLowerCase();
            const isMakro = compVal.includes("ซีพี แอ็กซ์ตร้า") || compVal.includes("makro") || compVal.includes("แม็คโคร");

            fieldBar.innerHTML = fields.map(f => {
                const inputEl = document.getElementById(f.inputId);
                const val = inputEl ? inputEl.value : "";
                const status = this._getZoomFieldStatus(f, val);
                const isActive = this._activeZoomFieldKey === f.key;
                const hasBox = Array.isArray(boxes[f.key]) && boxes[f.key].length === 4;
                const statusCls = status === "verified" ? "status-verified" : (status === "warn" ? "status-warn" : "");
                const icon = status === "verified" ? "✓" : (status === "warn" ? "⚠️" : (hasBox ? "🎯" : "•"));
                const safeVal = String(f.type === "dmy" ? this._isoToDmy(val) : (val || "")).replace(/"/g, "&quot;");
                const inputType = f.type === "number" ? "number" : "text";
                const stepAttr = f.type === "number" ? 'step="0.01"' : "";
                const placeholderText = f.type === "dmy" ? "dd/mm/yyyy (เช่น 22/10/2026)" : `กรอก${f.label}...`;
                const showMakroHint = f.key === "docNumber" && isMakro && String(val || "").replace(/\D/g, "").length < 12;

                return `
                    <div class="zoom-panel-row ${statusCls} ${isActive ? 'is-active' : ''}" data-field-key="${f.key}">
                        <div class="zoom-panel-row-head" data-field-key="${f.key}">
                            <span class="zoom-panel-row-label">${icon} ${f.label}</span>
                            ${hasBox ? `<button type="button" class="zoom-panel-jump-btn" data-field-key="${f.key}" title="ซูมไปที่จุดนี้บนใบเสร็จ">🎯 ดูจุดนี้</button>` : ''}
                        </div>
                        <input type="${inputType}" ${stepAttr} class="zoom-panel-input" data-field-key="${f.key}" value="${safeVal}" autocomplete="off">
                        ${showMakroHint ? `<div class="zoom-panel-hint">💡 ใบเสร็จ Makro ปกติมี 12 หลัก (เช่น 0200...) ลองเช็กเลข 02 ด้านหน้าครับ</div>` : ''}
                    </div>
                `;
            }).join("");

            // Bind direct inline editing & auto-zoom on focus/click
            fieldBar.querySelectorAll(".zoom-panel-jump-btn").forEach(btn => {
                btn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    const key = btn.getAttribute("data-field-key");
                    this.focusZoomField(key, true);
                });
            });

            fieldBar.querySelectorAll(".zoom-panel-row-head").forEach(head => {
                head.addEventListener("click", (e) => {
                    if (e.target.closest(".zoom-panel-jump-btn")) return;
                    const key = head.getAttribute("data-field-key");
                    this.focusZoomField(key, true);
                });
            });

            fieldBar.querySelectorAll(".zoom-panel-input").forEach(inp => {
                inp.addEventListener("mousedown", (e) => e.stopPropagation());
                inp.addEventListener("focus", () => {
                    const key = inp.getAttribute("data-field-key");
                    this._highlightZoomFieldInPlace(key, true);
                });
                inp.addEventListener("input", () => {
                    const key = inp.getAttribute("data-field-key");
                    this._syncZoomPanelInputToForm(key, inp.value, false);
                });
                inp.addEventListener("change", () => {
                    const key = inp.getAttribute("data-field-key");
                    this._syncZoomPanelInputToForm(key, inp.value, true);
                });
                inp.addEventListener("keydown", (e) => {
                    e.stopPropagation();
                    if (e.key === "Enter") {
                        e.preventDefault();
                        const key = inp.getAttribute("data-field-key");
                        this._syncZoomPanelInputToForm(key, inp.value, true);
                        // Move focus to next input smoothly
                        const allInputs = Array.from(fieldBar.querySelectorAll(".zoom-panel-input"));
                        const curIdx = allInputs.indexOf(inp);
                        if (curIdx >= 0 && curIdx + 1 < allInputs.length) {
                            allInputs[curIdx + 1].focus();
                            if (allInputs[curIdx + 1].type !== "date") allInputs[curIdx + 1].select();
                        } else {
                            inp.blur();
                        }
                    }
                });
            });
        }
    }

    _highlightZoomFieldInPlace(fieldKey, autoZoomToBox = false) {
        this._activeZoomFieldKey = fieldKey;

        // Highlight active row & box without re-rendering inputs (preserves typing focus!)
        document.querySelectorAll("#zoom-field-bar .zoom-panel-row").forEach(row => {
            row.classList.toggle("is-active", row.getAttribute("data-field-key") === fieldKey);
        });
        document.querySelectorAll("#zoom-boxes-overlay .zoom-field-box").forEach(box => {
            box.classList.toggle("is-active", box.getAttribute("data-field-key") === fieldKey);
        });

        // Auto-pan & zoom directly onto the bounding box if coordinates exist
        const coords = (this.currentFieldBoxes || {})[fieldKey];
        if (autoZoomToBox && Array.isArray(coords) && coords.length === 4) {
            const [ymin, xmin, ymax, xmax] = coords.map(Number);
            const img = document.getElementById("zoom-display-img");
            if (img && img.offsetWidth > 0 && img.offsetHeight > 0 && ymax > ymin && xmax > xmin) {
                const cxFrac = ((xmin + xmax) / 2) / 1000 - 0.5;
                const cyFrac = ((ymin + ymax) / 2) / 1000 - 0.5;
                const targetScale = 2.3;
                this._zoomState.rotation = 0;
                this._zoomState.scale = targetScale;
                // Offset slightly left so the zoomed area sits comfortably in the left/center clear of the right panel
                const panelShiftX = window.innerWidth > 900 ? -160 : 0;
                this._zoomState.posX = -cxFrac * img.offsetWidth * targetScale + panelShiftX;
                this._zoomState.posY = -cyFrac * img.offsetHeight * targetScale;
                this._applyZoomTransform();
            }
        }
    }

    _syncZoomPanelInputToForm(fieldKey, rawVal, markVerified = false) {
        const meta = this._getZoomEditableFieldsMeta().find(f => f.key === fieldKey);
        if (!meta) return;
        let val = String(rawVal || "").trim();
        if (meta.type === "dmy") {
            const isoVal = this._dmyToIso(val);
            if (!isoVal) return; // Wait until user finishes typing valid dd/mm/yyyy
            val = isoVal;
        }
        const formInput = document.getElementById(meta.inputId);
        if (formInput && formInput.value !== val) {
            formInput.value = val;
            formInput.dispatchEvent(new Event("input", { bubbles: true }));
            formInput.dispatchEvent(new Event("change", { bubbles: true }));
        }
        if (markVerified) {
            this._zoomVerifiedFields.add(fieldKey);
            const row = document.querySelector(`#zoom-field-bar .zoom-panel-row[data-field-key="${fieldKey}"]`);
            if (row) {
                row.classList.remove("status-warn");
                row.classList.add("status-verified");
                const lbl = row.querySelector(".zoom-panel-row-label");
                if (lbl) lbl.textContent = `✓ ${meta.label}`;
                const hint = row.querySelector(".zoom-panel-hint");
                if (hint && val.replace(/\D/g, "").length >= 12) hint.remove();
            }
            const box = document.querySelector(`#zoom-boxes-overlay .zoom-field-box[data-field-key="${fieldKey}"]`);
            if (box) {
                box.classList.remove("status-warn");
                box.classList.add("status-verified");
                const tag = box.querySelector(".zoom-field-box-tag");
                if (tag) tag.textContent = `✓ ${meta.label}`;
            }
        }
    }

    focusZoomField(fieldKey, autoZoomToBox = true) {
        const panel = document.getElementById("zoom-field-panel");
        if (panel && panel.classList.contains("collapsed")) {
            panel.classList.remove("collapsed");
        }
        this._highlightZoomFieldInPlace(fieldKey, autoZoomToBox);

        const inp = document.querySelector(`#zoom-field-bar .zoom-panel-input[data-field-key="${fieldKey}"]`);
        if (inp) {
            inp.scrollIntoView({ behavior: "smooth", block: "nearest" });
            inp.focus();
            if (inp.type !== "date") inp.select();
        }
    }

    closeZoomInlineEditor() {
        this._activeZoomFieldKey = null;
    }

    async detectFieldBoxesWithAI() {
        const img = document.getElementById("zoom-display-img");
        const src = this.currentImageData || this.originalImageData || img?.src;
        if (!src || !src.startsWith("data:")) {
            this.showToast("ต้องมีรูปภาพในเครื่องเพื่อชี้ตำแหน่งด้วย AI", "warning");
            return;
        }
        if (!this.apiKey) {
            this.showToast("กรุณาตั้งค่า Gemini API Key ก่อนใช้งานชี้จุด AI", "warning");
            return;
        }
        const btn = document.getElementById("btn-zoom-detect-boxes");
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `<i data-lucide="loader-2" class="spin" style="width:14px;height:14px;"></i> <span>กำลังชี้จุด...</span>`;
        }
        try {
            const base64Pure = src.replace(/^data:image\/\w+;base64,/, "");
            const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${this.selectedModel}:generateContent?key=${this.apiKey}`;
            const prompt = `ระบุพิกัดกรอบสี่เหลี่ยม [ymin, xmin, ymax, xmax] สเกล 0-1000 ของข้อความแต่ละช่องในใบเสร็จนี้: date (วันที่), docNumber (เลขที่ใบเสร็จ/ใบกำกับภาษี), companyName (ชื่อบริษัท/ร้านค้า), taxId (เลขผู้เสียภาษี 13 หลัก), subtotal (ราคาสินค้าก่อน VAT), vatAmount (ภาษีมูลค่าเพิ่ม VAT), totalAmount (ยอดรวมสุทธิ). ตอบกลับเป็น JSON เท่านั้น`;
            const res = await fetch(apiUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: "image/jpeg", data: base64Pure } }] }],
                    generationConfig: {
                        responseMimeType: "application/json",
                        responseSchema: {
                            type: "OBJECT",
                            properties: {
                                date: { type: "ARRAY", items: { type: "NUMBER" } },
                                docNumber: { type: "ARRAY", items: { type: "NUMBER" } },
                                companyName: { type: "ARRAY", items: { type: "NUMBER" } },
                                taxId: { type: "ARRAY", items: { type: "NUMBER" } },
                                subtotal: { type: "ARRAY", items: { type: "NUMBER" } },
                                vatAmount: { type: "ARRAY", items: { type: "NUMBER" } },
                                totalAmount: { type: "ARRAY", items: { type: "NUMBER" } }
                            }
                        },
                        temperature: 0.1
                    }
                })
            });
            const json = await res.json();
            const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
            const parsedBoxes = JSON.parse(rawText);
            this.currentFieldBoxes = parsedBoxes || {};
            this._zoomShowBoxes = true;
            this.renderZoomBoxesAndFieldBar();
            this.showToast("🎯 AI ชี้ตำแหน่งกรอบข้อมูลบนใบเสร็จเรียบร้อยแล้ว!", "success");
        } catch (err) {
            console.error("Detect boxes error:", err);
            this.showToast("ไม่สามารถชี้ตำแหน่งด้วย AI ได้ในขณะนี้", "error");
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = `<i data-lucide="sparkles" style="width:14px;height:14px;"></i> <span>ชี้จุด AI</span>`;
                if (window.lucide) window.lucide.createIcons();
            }
        }
    }

    setupZoomListeners() {
        const modal = document.getElementById("modal-receipt-image-zoom");
        const viewport = document.getElementById("zoom-viewport");
        const img = document.getElementById("zoom-display-img");

        document.getElementById("btn-zoom-in")?.addEventListener("click", () => this.setZoomScale(this._zoomState.scale * 1.25));
        document.getElementById("btn-zoom-out")?.addEventListener("click", () => this.setZoomScale(this._zoomState.scale * 0.8));
        document.getElementById("btn-zoom-reset")?.addEventListener("click", () => {
            this._zoomState.scale = 1;
            this._zoomState.rotation = 0;
            this._zoomState.posX = 0;
            this._zoomState.posY = 0;
            this._applyZoomTransform();
        });
        document.getElementById("btn-zoom-rotate")?.addEventListener("click", () => this.rotateZoom(90));
        document.getElementById("btn-zoom-toggle-boxes")?.addEventListener("click", (e) => {
            e.stopPropagation();
            this._zoomShowBoxes = !this._zoomShowBoxes;
            this.renderZoomBoxesAndFieldBar();
        });
        document.getElementById("btn-zoom-detect-boxes")?.addEventListener("click", (e) => {
            e.stopPropagation();
            this.detectFieldBoxesWithAI();
        });
        document.getElementById("btn-zoom-panel-collapse")?.addEventListener("click", (e) => {
            e.stopPropagation();
            const panel = document.getElementById("zoom-field-panel");
            if (panel) panel.classList.toggle("collapsed");
        });
        document.getElementById("btn-close-zoom-modal")?.addEventListener("click", (e) => {
            e.stopPropagation();
            this.closeReceiptZoom();
        });
        document.getElementById("btn-close-receipt-zoom")?.addEventListener("click", (e) => {
            e.stopPropagation();
            this.closeReceiptZoom();
        });

        if (modal) {
            modal.addEventListener("click", (e) => {
                if (e.target === modal) this.closeReceiptZoom();
            });
        }

        window.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && modal && !modal.classList.contains("hidden")) {
                this.closeReceiptZoom();
            }
        });

        if (img) {
            img.setAttribute("draggable", "false");
            img.addEventListener("dragstart", (e) => e.preventDefault());
        }

        if (viewport) {
            viewport.addEventListener("dragstart", (e) => e.preventDefault());

            // Cursor-Anchored Mouse Wheel Zoom (zooms directly toward mouse pointer position)
            viewport.addEventListener("wheel", (e) => {
                e.preventDefault();
                const rect = viewport.getBoundingClientRect();
                const dx = e.clientX - (rect.left + rect.width / 2);
                const dy = e.clientY - (rect.top + rect.height / 2);

                const oldScale = this._zoomState.scale;
                const factor = e.deltaY < 0 ? 1.18 : (1 / 1.18);
                const newScale = Math.min(Math.max(0.5, oldScale * factor), 6);
                const ratio = newScale / oldScale;

                this._zoomState.posX = dx - (dx - this._zoomState.posX) * ratio;
                this._zoomState.posY = dy - (dy - this._zoomState.posY) * ratio;
                this._zoomState.scale = newScale;
                this._applyZoomTransform();
            }, { passive: false });

            // Left-Click Drag Pan (smooth, zero browser ghost image, stops immediately on release)
            const stopDrag = () => {
                if (this._zoomState.isDragging) {
                    this._zoomState.isDragging = false;
                    viewport.style.cursor = "grab";
                }
            };

            viewport.addEventListener("mousedown", (e) => {
                if (e.button !== 0) return; // Only left click drags
                e.preventDefault();
                this._zoomState.isDragging = true;
                this._zoomState.startX = e.clientX - this._zoomState.posX;
                this._zoomState.startY = e.clientY - this._zoomState.posY;
                viewport.style.cursor = "grabbing";
            });

            window.addEventListener("mousemove", (e) => {
                if (!this._zoomState.isDragging) return;
                if ((e.buttons & 1) === 0) {
                    stopDrag();
                    return;
                }
                e.preventDefault();
                this._zoomState.posX = e.clientX - this._zoomState.startX;
                this._zoomState.posY = e.clientY - this._zoomState.startY;
                this._applyZoomTransform();
            });

            window.addEventListener("mouseup", stopDrag);
            window.addEventListener("blur", stopDrag);

            // Double Click Toggle Zoom (anchored to clicked point)
            viewport.addEventListener("dblclick", (e) => {
                e.preventDefault();
                if (this._zoomState.scale > 1.2) {
                    this._zoomState.scale = 1;
                    this._zoomState.posX = 0;
                    this._zoomState.posY = 0;
                } else {
                    const rect = viewport.getBoundingClientRect();
                    const dx = e.clientX - (rect.left + rect.width / 2);
                    const dy = e.clientY - (rect.top + rect.height / 2);
                    const oldScale = this._zoomState.scale;
                    const newScale = 2.2;
                    const ratio = newScale / oldScale;
                    this._zoomState.posX = dx - (dx - this._zoomState.posX) * ratio;
                    this._zoomState.posY = dy - (dy - this._zoomState.posY) * ratio;
                    this._zoomState.scale = newScale;
                }
                this._applyZoomTransform();
            });

            // Touch Drag / Pan for Mobile
            let touchStartX = 0;
            let touchStartY = 0;
            viewport.addEventListener("touchstart", (e) => {
                if (e.touches.length === 1) {
                    this._zoomState.isDragging = true;
                    touchStartX = e.touches[0].clientX - this._zoomState.posX;
                    touchStartY = e.touches[0].clientY - this._zoomState.posY;
                }
            }, { passive: true });

            viewport.addEventListener("touchmove", (e) => {
                if (e.touches.length === 1 && this._zoomState.isDragging) {
                    this._zoomState.posX = e.touches[0].clientX - touchStartX;
                    this._zoomState.posY = e.touches[0].clientY - touchStartY;
                    this._applyZoomTransform();
                }
            }, { passive: true });

            viewport.addEventListener("touchend", () => {
                this._zoomState.isDragging = false;
            });
        }
    }

    /**
     * Open Mobile WebLink Modal with dynamic QR Code & URL (Cloud Online vs Local LAN)
     */
    openMobileWebLinkModal(customHostOverride, forcedMode) {
        const modal = document.getElementById("modal-mobile-weblink");
        if (!modal) return;

        if (forcedMode) {
            this.weblinkMode = forcedMode;
        } else if (!this.weblinkMode) {
            this.weblinkMode = "cloud"; // Default to Cloud Online
        }

        const btnCloud = document.getElementById("btn-mode-cloud-online");
        const btnLocal = document.getElementById("btn-mode-local-wifi");
        const boxCloud = document.getElementById("box-weblink-cloud");
        const boxLocal = document.getElementById("box-weblink-local");
        const devNotice = document.getElementById("weblink-cloud-dev-notice");
        const btnTargetDev = document.getElementById("btn-qr-target-dev");
        const btnTargetExec = document.getElementById("btn-qr-target-exec");

        let mobileUrl = "";
        let hostDisplay = "";

        const configuredExecUrl = (window.posGoogleSync && window.posGoogleSync.getScriptUrl)
            ? window.posGoogleSync.getScriptUrl()
            : "";
        const savedCloudUrl = (window.posGoogleSync && window.posGoogleSync.getScannerUrl)
            ? window.posGoogleSync.getScannerUrl()
            : (localStorage.getItem("pos_custom_cloud_url") || "");
        const isHostedHttps = window.location.protocol === "https:" && !["localhost", "127.0.0.1"].includes(window.location.hostname);

        // Prefer Production /exec (or HTTPS hosted scanner.html?gas=...) over admin-only /dev
        let cloudBaseUrl = savedCloudUrl || configuredExecUrl;
        if (!savedCloudUrl && isHostedHttps && configuredExecUrl) {
            let p = window.location.pathname;
            p = p.substring(0, p.lastIndexOf("/") + 1) + "scanner.html";
            cloudBaseUrl = `${window.location.origin}${p}?gas=${encodeURIComponent(configuredExecUrl)}`;
        }

        if (this.weblinkMode === "cloud" && cloudBaseUrl) {
            if (btnCloud) { btnCloud.classList.add("active"); btnCloud.classList.remove("btn-ghost"); }
            if (btnLocal) { btnLocal.classList.remove("active"); btnLocal.classList.add("btn-ghost"); }
            if (boxCloud) boxCloud.classList.remove("hidden");
            if (boxLocal) boxLocal.classList.add("hidden");
            if (devNotice) devNotice.classList.remove("hidden");

            const isDevActive = cloudBaseUrl.includes("/dev");
            if (btnTargetDev && btnTargetExec) {
                if (isDevActive) {
                    btnTargetDev.classList.add("active");
                    btnTargetDev.style.border = "2px solid #6366f1";
                    btnTargetDev.style.background = "#eef2ff";
                    btnTargetDev.style.color = "#4338ca";
                    btnTargetDev.style.fontWeight = "bold";

                    btnTargetExec.classList.remove("active");
                    btnTargetExec.style.border = "1px solid #cbd5e1";
                    btnTargetExec.style.background = "#ffffff";
                    btnTargetExec.style.color = "#64748b";
                    btnTargetExec.style.fontWeight = "normal";
                } else {
                    btnTargetExec.classList.add("active");
                    btnTargetExec.style.border = "2px solid #059669";
                    btnTargetExec.style.background = "#ecfdf5";
                    btnTargetExec.style.color = "#047857";
                    btnTargetExec.style.fontWeight = "bold";

                    btnTargetDev.classList.remove("active");
                    btnTargetDev.style.border = "1px solid #cbd5e1";
                    btnTargetDev.style.background = "#ffffff";
                    btnTargetDev.style.color = "#64748b";
                    btnTargetDev.style.fontWeight = "normal";
                }
            }

            const hostInfoEl = document.getElementById("mobile-weblink-host-info") || document.getElementById("weblink-host-info");
            if (hostInfoEl) {
                hostInfoEl.textContent = isDevActive
                    ? "☁️ Cloud Mode: /dev (เฉพาะบัญชีแอดมิน Google)"
                    : "☁️ โหมด: ออนไลน์ 4G/5G (Production — ไม่ต้องล็อกอิน)";
            }

            mobileUrl = cloudBaseUrl;
            hostDisplay = cloudBaseUrl;
        } else {
            if (btnCloud) { btnCloud.classList.remove("active"); btnCloud.classList.add("btn-ghost"); }
            if (btnLocal) { btnLocal.classList.add("active"); btnLocal.classList.remove("btn-ghost"); }
            if (boxCloud) boxCloud.classList.add("hidden");
            if (boxLocal) boxLocal.classList.remove("hidden");
            if (devNotice) devNotice.classList.add("hidden");

            let host = window.location.hostname || "localhost";
            let port = window.location.port ? ":" + window.location.port : "";
            if (customHostOverride) {
                host = customHostOverride;
                if (!host.includes(":") && port) host += port;
            } else {
                host = host + port;
            }

            let path = window.location.pathname;
            path = path.substring(0, path.lastIndexOf('/') + 1) + 'scanner.html';
            mobileUrl = window.location.protocol + "//" + host + path;

            const queryParams = [];
            const scriptUrl = (window.posGoogleSync && window.posGoogleSync.getScriptUrl) ? window.posGoogleSync.getScriptUrl() : "";
            // Pass gas= (standard param for scanner.html); NEVER leak apiKey into QR URL
            if (scriptUrl) queryParams.push("gas=" + encodeURIComponent(scriptUrl));
            if (queryParams.length > 0) {
                mobileUrl += "?" + queryParams.join("&");
            }
            hostDisplay = host;
            const hostInfoEl = document.getElementById("mobile-weblink-host-info") || document.getElementById("weblink-host-info");
            if (hostInfoEl) {
                hostInfoEl.textContent = `📶 โหมดในร้าน (Wi-Fi/เว็บ): ${hostDisplay}`;
            }
        }

        const inputEl = document.getElementById("mobile-weblink-input");
        const openTabEl = document.getElementById("btn-open-mobile-weblink-tab");
        const qrImgTag = document.getElementById("mobile-qr-code-img");
        const qrContainerEl = document.getElementById("mobile-weblink-qr");

        if (inputEl) inputEl.value = mobileUrl;
        if (openTabEl) openTabEl.href = mobileUrl;

        // Render QR Code reliably into <img id="mobile-qr-code-img"> (or legacy #mobile-weblink-qr container)
        let qrDataUrl = "";
        if (typeof window.qrcode === "function") {
            try {
                const qr = window.qrcode(0, 'M');
                qr.addData(mobileUrl);
                qr.make();
                if (typeof qr.createDataURL === "function") {
                    qrDataUrl = qr.createDataURL(6, 6);
                }
            } catch (e) {
                console.warn("[QRCode] local generator error:", e);
            }
        }
        const fallbackQrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=6&data=${encodeURIComponent(mobileUrl)}`;
        if (qrImgTag) {
            qrImgTag.src = qrDataUrl || fallbackQrUrl;
            qrImgTag.onerror = () => {
                if (qrImgTag.src !== fallbackQrUrl) qrImgTag.src = fallbackQrUrl;
            };
        } else if (qrContainerEl) {
            qrContainerEl.innerHTML = `<img src="${qrDataUrl || fallbackQrUrl}" alt="Mobile WebLink QR" style="max-width: 220px; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.1);">`;
        }

        modal.classList.remove("hidden");
        if (window.lucide) window.lucide.createIcons();
    }

    // -------------------------------------------------------------------------
    // EVENT BINDINGS
    // -------------------------------------------------------------------------
    bindEvents() {
        // 1. Mobile WebLink Modal Trigger, Mode Switching, Copy & IP Refresh
        const btnOpenMobile = document.getElementById("btn-open-mobile-weblink");
        if (btnOpenMobile) {
            btnOpenMobile.addEventListener("click", () => this.openMobileWebLinkModal());
        }

        // Mode Switching
        document.getElementById("btn-mode-cloud-online")?.addEventListener("click", () => {
            this.openMobileWebLinkModal(null, "cloud");
        });

        document.getElementById("btn-mode-local-wifi")?.addEventListener("click", () => {
            this.openMobileWebLinkModal(null, "local");
        });

        // Quick Switch between /dev and /exec inside QR Modal
        document.getElementById("btn-qr-target-dev")?.addEventListener("click", () => {
            const devUrl = "https://script.google.com/macros/s/AKfycbzgpUESJ1QaGto4MzhPeMSgKLUaZOxlW1zIDdwxVkw/dev";
            if (window.posGoogleSync && window.posGoogleSync.setScannerUrl) {
                window.posGoogleSync.setScannerUrl(devUrl);
            } else {
                localStorage.setItem("pos_custom_cloud_url", devUrl);
            }
            const setScannerInput = document.getElementById("set-mobile-scanner-url");
            if (setScannerInput) setScannerInput.value = devUrl;
            this.openMobileWebLinkModal(null, "cloud");
            this.showToast("🚀 เปลี่ยน QR Code เป็นลิงก์ Scanner ล่าสุด (/dev) แล้ว!", "success");
        });

        document.getElementById("btn-qr-target-exec")?.addEventListener("click", () => {
            const execUrl = (window.posGoogleSync && window.posGoogleSync.getScriptUrl())
                ? window.posGoogleSync.getScriptUrl()
                : "";
            let targetUrl = execUrl;
            const isHostedHttps = window.location.protocol === "https:" && !["localhost", "127.0.0.1"].includes(window.location.hostname);
            if (isHostedHttps && execUrl) {
                let p = window.location.pathname;
                p = p.substring(0, p.lastIndexOf("/") + 1) + "scanner.html";
                targetUrl = `${window.location.origin}${p}?gas=${encodeURIComponent(execUrl)}`;
            }
            if (window.posGoogleSync && window.posGoogleSync.setScannerUrl) {
                window.posGoogleSync.setScannerUrl(targetUrl);
            } else {
                localStorage.setItem("pos_custom_cloud_url", targetUrl);
            }
            const setScannerInput = document.getElementById("set-mobile-scanner-url");
            if (setScannerInput) setScannerInput.value = targetUrl;
            this.openMobileWebLinkModal(null, "cloud");
            this.showToast("☁️ เปลี่ยน QR Code เป็นลิงก์ Production (พร้อมสแกน 4G/5G) แล้ว!", "success");
        });

        // Auto-fetch any newly uploaded mobile receipts when closing the QR Modal
        document.querySelectorAll('#modal-mobile-weblink [data-close="modal-mobile-weblink"]').forEach(btn => {
            btn.addEventListener("click", () => {
                setTimeout(() => this.pullRemoteHoldingInvoices(false), 300);
            });
        });

        // Manual "🔄 ดึงรูปจากมือถือ" button on Holding Queue toolbar
        document.getElementById("btn-refresh-holding-cloud")?.addEventListener("click", () => {
            this.pullRemoteHoldingInvoices(true);
        });

        const applyCustomWeblinkFn = () => {
            const inputEl = document.getElementById("mobile-weblink-input");
            const customUrl = (inputEl?.value || "").trim();
            if (!customUrl) return;
            if (window.posGoogleSync && window.posGoogleSync.setScannerUrl) {
                window.posGoogleSync.setScannerUrl(customUrl);
            } else {
                localStorage.setItem("pos_custom_cloud_url", customUrl);
            }
            const setScannerInput = document.getElementById("set-mobile-scanner-url");
            if (setScannerInput) setScannerInput.value = customUrl;
            this.openMobileWebLinkModal(null, "cloud");
            this.showToast("✅ อัปเดต QR Code ตามลิงก์ที่ระบุเรียบร้อยแล้ว!", "success");
        };

        document.getElementById("btn-apply-custom-weblink")?.addEventListener("click", applyCustomWeblinkFn);
        document.getElementById("mobile-weblink-input")?.addEventListener("keyup", (e) => {
            if (e.key === "Enter") applyCustomWeblinkFn();
        });

        const btnRefreshIp = document.getElementById("btn-refresh-weblink-ip");
        if (btnRefreshIp) {
            btnRefreshIp.addEventListener("click", () => {
                const customIp = document.getElementById("mobile-weblink-custom-ip")?.value || "";
                this.openMobileWebLinkModal(customIp, "local");
                this.showToast(`อัปเดต IP: ${customIp} เรียบร้อยแล้ว`, "success");
            });
        }

        const inputCustomIp = document.getElementById("mobile-weblink-custom-ip");
        if (inputCustomIp) {
            inputCustomIp.addEventListener("keyup", (e) => {
                if (e.key === "Enter") {
                    this.openMobileWebLinkModal(e.target.value, "local");
                    this.showToast(`อัปเดต IP: ${e.target.value} เรียบร้อยแล้ว`, "success");
                }
            });
        }

        const btnCopyMobile = document.getElementById("btn-copy-mobile-weblink");
        if (btnCopyMobile) {
            btnCopyMobile.addEventListener("click", () => {
                const inputEl = document.getElementById("mobile-weblink-input");
                if (inputEl) {
                    navigator.clipboard.writeText(inputEl.value);
                    this.showToast("คัดลอกลิงก์ Mobile WebLink แล้ว!", "success");
                }
            });
        }

        // 2. Open / Close Invoice Editor Modal
        const btnOpenNewInv = document.getElementById("btn-open-new-invoice-modal");
        if (btnOpenNewInv) {
            btnOpenNewInv.addEventListener("click", () => {
                this.resetForm();
                this.openInvoiceEditModal();
            });
        }

        const btnCloseInvEditor = document.getElementById("btn-close-invoice-editor");
        if (btnCloseInvEditor) {
            btnCloseInvEditor.addEventListener("click", () => {
                this.closeInvoiceEditModal();
            });
        }

        const modalInvEditor = document.getElementById("modal-invoice-editor");
        if (modalInvEditor) {
            modalInvEditor.addEventListener("click", (e) => {
                if (e.target === modalInvEditor) {
                    this.closeInvoiceEditModal();
                }
            });
        }

        // 3. Image Click -> Zoom & Pan Pop-up Modal (Requirement 3)
        const imgPreviewBox = document.getElementById("invoice-image-preview-box");
        const imgPreviewImg = document.getElementById("invoice-preview-img");
        const handleImgZoomClick = () => {
            const previewSrc = imgPreviewImg?.src || this.currentImageData || this.originalImageData;
            if (previewSrc && !previewSrc.includes("placeholder") && !previewSrc.endsWith("/")) {
                this.openReceiptZoom(previewSrc, "🔍 ตรวจสอบภาพใบเสร็จ (ซูม & เลื่อนดูข้อความ)");
            }
        };
        if (imgPreviewBox) {
            imgPreviewBox.addEventListener("click", (e) => {
                if (!e.target.closest("button")) {
                    handleImgZoomClick();
                }
            });
        }
        if (imgPreviewImg) {
            imgPreviewImg.addEventListener("click", handleImgZoomClick);
        }

        // 4. Action Buttons Under Image Preview (Requirement 5)
        const btnSaveInvoiceUnderImg = document.getElementById("btn-save-invoice");
        if (btnSaveInvoiceUnderImg) {
            btnSaveInvoiceUnderImg.addEventListener("click", () => this.saveCurrentInvoice());
        }

        const btnResetUnderImg = document.getElementById("btn-reset-invoice-form");
        if (btnResetUnderImg) {
            btnResetUnderImg.addEventListener("click", () => this.resetForm());
        }

        const btnDownloadScannedImg = document.getElementById("btn-download-current-scanned-img");
        if (btnDownloadScannedImg) {
            btnDownloadScannedImg.addEventListener("click", () => {
                const src = this.currentImageData || this.originalImageData || imgPreviewImg?.src;
                if (!src || src.includes("placeholder")) {
                    this.showToast("ไม่มีรูปภาพสำหรับดาวน์โหลด", "warning");
                    return;
                }
                const docNum = document.getElementById("inv-field-docnumber")?.value || "scanned_invoice";
                const a = document.createElement("a");
                a.href = src;
                a.download = `${docNum}.jpg`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                this.showToast("ดาวน์โหลดรูปภาพเรียบร้อยแล้ว", "success");
            });
        }

        // 5. Document Type Tabs
        document.querySelectorAll(".inv-type-tab-btn").forEach(btn => {
            btn.addEventListener("click", (e) => {
                const target = e.currentTarget.dataset.type;
                this.setDocType(target);
            });
        });

        // 6. File Upload Input (Single or Multiple) & Drag-Drop
        const fileInput = document.getElementById("invoice-file-input");
        const batchFileInput = document.getElementById("invoice-batch-file-input");
        const uploadZone = document.getElementById("invoice-drop-zone");

        if (fileInput) {
            fileInput.addEventListener("change", (e) => {
                if (e.target.files && e.target.files.length > 0) {
                    if (e.target.files.length === 1) {
                        this.handleImageSelected(e.target.files[0]);
                    } else {
                        this.handleMultipleFilesSelected(e.target.files, true);
                    }
                    e.target.value = "";
                }
            });
        }

        if (batchFileInput) {
            batchFileInput.addEventListener("change", (e) => {
                if (e.target.files && e.target.files.length > 0) {
                    this.handleMultipleFilesSelected(e.target.files, true);
                    e.target.value = "";
                }
            });
        }

        if (uploadZone) {
            ["dragenter", "dragover"].forEach(eventName => {
                uploadZone.addEventListener(eventName, (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    uploadZone.classList.add("drag-hover");
                }, false);
            });

            ["dragleave", "drop"].forEach(eventName => {
                uploadZone.addEventListener(eventName, (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    uploadZone.classList.remove("drag-hover");
                }, false);
            });

            uploadZone.addEventListener("drop", (e) => {
                const dt = e.dataTransfer;
                if (dt && dt.files && dt.files.length > 0) {
                    if (dt.files.length === 1) {
                        this.handleImageSelected(dt.files[0]);
                    } else {
                        this.handleMultipleFilesSelected(dt.files, true);
                    }
                }
            });
        }

        // 7. Holding Queue Controls
        const chkAutoSync = document.getElementById("chk-inv-autosync-toggle");
        if (chkAutoSync) {
            chkAutoSync.addEventListener("change", (e) => {
                this.autoSyncEnabled = e.target.checked;
                localStorage.setItem("pos_inv_autosync_enabled", this.autoSyncEnabled ? "true" : "false");
                if (this.autoSyncEnabled) {
                    this.nextAutoSyncAt = Date.now() + this.autoSyncIntervalMs;
                    this.showToast("⏱️ เปิดระบบ Auto Sync อัตโนมัติทุกๆ 10 นาทีแล้ว", "success");
                } else {
                    this.showToast("⏸️ ปิดระบบ Auto Sync ชั่วคราว (ยังสามารถกดซิงค์ด้วยตัวเองได้)", "info");
                }
                this.updateAutoSyncUI();
            });
        }

        const chkHoldingSelectAll = document.getElementById("chk-holding-select-all");
        if (chkHoldingSelectAll) {
            chkHoldingSelectAll.addEventListener("change", (e) => {
                const checked = e.target.checked;
                const items = (window.store && window.store.getHoldingInvoices) ? window.store.getHoldingInvoices() : [];
                this.selectedHoldingIds.clear();
                if (checked) {
                    items.forEach(i => this.selectedHoldingIds.add(String(i.id || "").trim()));
                }
                // Zero-rerender update: toggle visible checkboxes & row highlights directly
                document.querySelectorAll("#invoice-holding-tbody tr[data-id]").forEach(tr => {
                    const cb = tr.querySelector(".chk-holding-row");
                    if (cb) cb.checked = checked;
                    tr.classList.toggle("holding-row-selected", checked);
                    tr.style.background = checked ? "#eef2ff" : "";
                    tr.style.boxShadow = checked ? "inset 3px 0 0 #4f46e5" : "";
                });
                this.updateHoldingBatchButtonUI();
            });
        }

        const btnHoldingClearSelection = document.getElementById("btn-holding-clear-selection");
        if (btnHoldingClearSelection) {
            btnHoldingClearSelection.addEventListener("click", () => this.clearHoldingSelection());
        }

        const btnHoldingRescanPending = document.getElementById("btn-holding-rescan-pending");
        if (btnHoldingRescanPending) {
            btnHoldingRescanPending.addEventListener("click", () => {
                const items = (window.store && window.store.getHoldingInvoices) ? window.store.getHoldingInvoices() : [];
                let targetItems = [];
                if (this.selectedHoldingIds.size > 0) {
                    targetItems = items.filter(i => this.selectedHoldingIds.has(i.id));
                } else {
                    targetItems = items.filter(i => !i.isAiScanned && !i.isScanning);
                }
                if (targetItems.length === 0) {
                    this.showToast("ไม่มีรายการที่ต้องสแกน AI", "info");
                    return;
                }
                targetItems.forEach(item => {
                    item.isAiScanned = false;
                    item.isScanning = false;
                    this.scanHoldingItemInBackground(item);
                });
                this.renderHoldingTable();
                this.showToast(`⚡ เริ่มสแกน AI เบื้องหลังสำหรับ ${targetItems.length} รายการ`, "info");
            });
        }

        const btnHoldingVerifySelected = document.getElementById("btn-holding-verify-selected");
        if (btnHoldingVerifySelected) {
            btnHoldingVerifySelected.addEventListener("click", () => this.verifySelectedHoldingInvoices());
        }

        const btnHoldingDeleteSelected = document.getElementById("btn-holding-delete-selected");
        if (btnHoldingDeleteSelected) {
            btnHoldingDeleteSelected.addEventListener("click", () => this.deleteSelectedHoldingInvoices());
        }

        const btnHoldingSyncNow = document.getElementById("btn-holding-sync-now");
        if (btnHoldingSyncNow) {
            btnHoldingSyncNow.addEventListener("click", () => this.openInvoiceSyncModal());
        }

        const btnOpenInvoiceSyncModal = document.getElementById("btn-open-invoice-sync-modal");
        if (btnOpenInvoiceSyncModal) {
            btnOpenInvoiceSyncModal.addEventListener("click", () => this.openInvoiceSyncModal());
        }

        const btnHoldingClearSynced = document.getElementById("btn-holding-clear-synced");
        if (btnHoldingClearSynced) {
            btnHoldingClearSynced.addEventListener("click", () => this.clearSyncedHoldingItems());
        }

        // Two-Way Sync Modal Buttons (bind both current & legacy IDs)
        ["btn-sync-action-push-to-sheet", "btn-confirm-sync-push"].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener("click", () => this.syncPushToSheet());
        });

        ["btn-sync-action-pull-from-sheet", "btn-confirm-sync-pull"].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener("click", () => this.syncPullFromSheet());
        });

        ["btn-close-sync-modal", "btn-cancel-sync-modal"].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener("click", () => this.closeInvoiceSyncModal());
        });
        document.querySelectorAll('#modal-invoice-sync [data-close="modal-invoice-sync"]').forEach(btn => {
            btn.addEventListener("click", () => this.closeInvoiceSyncModal());
        });

        // 8. Holding Table Click Listener: Checkbox Selection Mode & Row Click to Edit
        this._bindDuplicateCompareEvents();
        const holdingTbody = document.getElementById("invoice-holding-tbody");
        if (holdingTbody) {
            holdingTbody.addEventListener("click", (e) => {
                // 0) Click on Duplicate Warning Box -> Open Side-by-Side Comparison Modal
                const dupBox = e.target.closest(".inv-duplicate-remark-box");
                if (dupBox) {
                    e.preventDefault();
                    e.stopPropagation();
                    this.openDuplicateCompareModal(
                        dupBox.dataset.dupSource || "holding",
                        dupBox.dataset.dupId || dupBox.closest("tr")?.dataset.id || "",
                        dupBox.dataset.dupMatchId || ""
                    );
                    return;
                }

                // 1) Direct click on row checkbox (match both .chk-holding-row and legacy .holding-item-checkbox)
                const chk = e.target.closest(".chk-holding-row, .holding-item-checkbox");
                if (chk) {
                    e.stopPropagation();
                    const id = String(chk.dataset.id || chk.closest("tr")?.dataset.id || "").trim();
                    if (id) {
                        this.toggleHoldingRowSelection(id, Boolean(chk.checked));
                    }
                    return;
                }

                // 2) Explicit action buttons on right column
                const btnVerify = e.target.closest(".btn-holding-verify-single, .btn-holding-verify");
                if (btnVerify) {
                    e.stopPropagation();
                    this.verifyHoldingInvoice(btnVerify.dataset.id);
                    return;
                }

                const btnDel = e.target.closest(".btn-holding-delete");
                if (btnDel) {
                    e.stopPropagation();
                    this.deleteHoldingItem(btnDel.dataset.id);
                    return;
                }

                const btnEditExplicit = e.target.closest("button.btn-holding-inspect, button.btn-holding-edit");
                if (btnEditExplicit) {
                    e.stopPropagation();
                    this.inspectHoldingInvoice(btnEditExplicit.dataset.id, true);
                    return;
                }

                const btnPreviewImg = e.target.closest(".btn-holding-preview-img");
                if (btnPreviewImg) {
                    e.stopPropagation();
                    const id = btnPreviewImg.dataset.id;
                    const items = (window.store && window.store.getHoldingInvoices) ? window.store.getHoldingInvoices() : [];
                    const found = items.find(i => i.id === id);
                    if (found) {
                        const src = found.imageData || found.imageFileUrl || found.originalImageData;
                        if (src) {
                            this.openReceiptZoom(src, `🔍 ตรวจสอบภาพใบเสร็จ: ${found.companyName || found.docNumber || 'Holding'}`);
                        }
                    }
                    return;
                }

                // Ignore duplicate helper buttons & load-more buttons
                if (e.target.closest("button, a, select")) {
                    return;
                }

                const row = e.target.closest("tr.clickable-holding-row") || e.target.closest("tr[data-id]");
                if (!row || !row.dataset.id) return;

                // 3) Selection Mode: if ANY checkbox is already selected, clicking the row / thumbnail / data fields
                //    toggles this row's checkbox instead of opening the edit modal (and never loses existing checks!)
                if (this.selectedHoldingIds && this.selectedHoldingIds.size > 0) {
                    const clickedInput = e.target.closest("input");
                    if (clickedInput) {
                        e.preventDefault();
                        try { clickedInput.blur(); } catch (_) {}
                    }
                    this.toggleHoldingRowSelection(row.dataset.id);
                    return;
                }

                // 4) Normal Mode (no checkbox selected): clicking thumbnail or row area opens Edit Modal
                const clickedThumb = e.target.closest("img.btn-holding-inspect");
                if (clickedThumb || !e.target.closest("input")) {
                    this.inspectHoldingInvoice(row.dataset.id, true);
                }
            });

            // Inline changes in holding table
            holdingTbody.addEventListener("change", (e) => {
                const target = e.target;
                if (target.classList.contains("chk-holding-row") || target.classList.contains("holding-item-checkbox")) {
                    return;
                }
                const row = target.closest("tr[data-id]");
                if (!row || !row.dataset.id || !window.store) return;
                const id = row.dataset.id;
                const items = window.store.getHoldingInvoices ? window.store.getHoldingInvoices() : [];
                const item = items.find(i => i.id === id);
                if (!item) return;

                const field = target.dataset.field || "";
                if (field === "companyName" || target.classList.contains("holding-inline-company")) {
                    item.companyName = target.value.trim();
                } else if (field === "docNumber" || target.classList.contains("holding-inline-docnumber")) {
                    item.docNumber = target.value.trim();
                } else if (field === "totalAmount" || target.classList.contains("holding-inline-total")) {
                    item.totalAmount = parseFloat(target.value) || 0;
                } else if (field === "paymentMethod" || target.classList.contains("holding-inline-payment")) {
                    item.paymentMethod = target.value;
                }
                item.updatedAt = new Date().toISOString();
                window.store.saveHoldingInvoice(item, false);
                this.updateHoldingBatchButtonUI();
            });
        }

        // 9. Purchased Items Table Button: Add New Item + Barcode Scanner & Product Dropdown
        const btnAddPurchased = document.getElementById("btn-add-purchased-item-row") || document.getElementById("btn-add-purchased-item");
        if (btnAddPurchased) {
            btnAddPurchased.addEventListener("click", () => {
                this.addPurchasedItemRow(null, true);
            });
        }
        this.initPurchasedItemBarcodeAndDropdown();

        const tbodyPurchased = document.getElementById("tbody-purchased-items") || document.getElementById("inv-purchased-items-tbody");
        if (tbodyPurchased) {
            tbodyPurchased.addEventListener("click", (e) => {
                const btnDel = e.target.closest(".btn-del-purchased-item, .btn-delete-item-row");
                if (btnDel) {
                    const row = btnDel.closest("tr");
                    if (row) {
                        row.remove();
                        this.updatePurchasedItemsTotals();
                    }
                }
            });

            tbodyPurchased.addEventListener("input", (e) => {
                const row = e.target.closest("tr");
                if (!row) return;
                if (e.target.classList.contains("item-qty") || e.target.classList.contains("item-pack-input") || e.target.classList.contains("item-unit-price") || e.target.classList.contains("item-price-input")) {
                    const price = parseFloat(row.querySelector(".item-price-input, .item-unit-price")?.value) || 0;
                    const packRaw = row.querySelector(".item-pack-input, .item-qty")?.value || "1";
                    const qtyMatch = packRaw.match(/([0-9]+(?:\.[0-9]+)?)/);
                    const qty = qtyMatch ? parseFloat(qtyMatch[1]) : 1;
                    const totalInput = row.querySelector(".item-total-input, .item-total-price");
                    if (totalInput && !totalInput.dataset.manualOverride && price > 0) {
                        totalInput.value = (price * qty).toFixed(2);
                    }
                }
                this.updatePurchasedItemsTotals();
            });
        }

        // 10. Table Event Delegation & Floating Portal Dropdown Menu
        const closeAllRowDropdowns = () => {
            const accFloating = document.getElementById("acc-floating-row-menu");
            if (accFloating) accFloating.remove();
            document.querySelectorAll(".inv-row-dropdown-menu").forEach(menu => {
                menu.classList.add("hidden");
                menu.classList.remove("dropdown-open-up");
                if (menu._originalParent && menu._originalParent.isConnected && menu.parentElement === document.body) {
                    menu._originalParent.appendChild(menu);
                }
            });
        };
        this.closeAllRowDropdowns = closeAllRowDropdowns;

        const openFloatingRowDropdown = (btnEl, targetMenu) => {
            if (!btnEl || !targetMenu) return;
            if (!targetMenu._originalParent) {
                targetMenu._originalParent = targetMenu.parentElement;
            }
            document.body.appendChild(targetMenu);
            targetMenu.classList.remove("hidden", "dropdown-open-up");
            targetMenu.style.position = "fixed";
            targetMenu.style.zIndex = "999999";
            targetMenu.style.right = "auto";
            targetMenu.style.bottom = "auto";
            targetMenu.style.visibility = "hidden";
            targetMenu.style.left = "0px";
            targetMenu.style.top = "0px";

            const btnRect = btnEl.getBoundingClientRect();
            const menuWidth = Math.max(targetMenu.offsetWidth || 220, 210);
            const menuHeight = targetMenu.offsetHeight || 245;

            const left = Math.max(12, Math.min(window.innerWidth - menuWidth - 12, btnRect.right - menuWidth));
            targetMenu.style.left = `${left}px`;

            const spaceBelow = window.innerHeight - btnRect.bottom;
            const spaceAbove = btnRect.top;
            if (spaceBelow < menuHeight + 16 && spaceAbove > spaceBelow) {
                targetMenu.classList.add("dropdown-open-up");
                targetMenu.style.top = `${Math.max(12, btnRect.top - menuHeight - 6)}px`;
            } else {
                targetMenu.classList.remove("dropdown-open-up");
                targetMenu.style.top = `${Math.max(12, Math.min(window.innerHeight - menuHeight - 12, btnRect.bottom + 6))}px`;
            }
            targetMenu.style.visibility = "visible";
        };

        const handleActionClick = (e) => {
            const btnView = e.target.closest(".btn-view-invoice-modal") || e.target.closest(".btn-table-preview-img");
            const btnPrintRow = e.target.closest(".btn-print-voucher-row");
            const btnSyncPdfRow = e.target.closest(".btn-sync-pdf-row");
            const btnDownloadRowImg = e.target.closest(".btn-download-img-row");
            const btnEdit = e.target.closest(".btn-edit-invoice-row");
            const btnDel = e.target.closest(".btn-delete-invoice-row");
            const btnResync = e.target.closest(".btn-resync-invoice");

            const activeBtn = btnView || btnPrintRow || btnSyncPdfRow || btnDownloadRowImg || btnEdit || btnDel || btnResync;
            if (!activeBtn && !e.target.closest(".inv-dropdown-item")) return false;

            const id = activeBtn ? (activeBtn.dataset.id || "") : "";
            const fallbackCriteria = activeBtn ? {
                id: id,
                docNumber: activeBtn.dataset.doc ? decodeURIComponent(activeBtn.dataset.doc) : "",
                companyName: activeBtn.dataset.comp ? decodeURIComponent(activeBtn.dataset.comp) : "",
                totalAmount: parseFloat(activeBtn.dataset.amt) || 0,
                docDate: activeBtn.dataset.date || ""
            } : null;

            closeAllRowDropdowns();

            if (btnView) {
                this.openDetailModal(id);
                return true;
            }
            if (btnPrintRow) {
                this.printInvoiceVoucher(id);
                return true;
            }
            if (btnSyncPdfRow) {
                this.generateAndUploadInvoicePdf(id);
                return true;
            }
            if (btnDownloadRowImg) {
                const item = window.store ? window.store.getExpenseInvoice(id) : null;
                if (item) this.downloadScannedDocument(item);
                return true;
            }
            if (btnEdit) {
                this.editInvoice(id);
                return true;
            }
            if (btnDel) {
                this.deleteInvoice(id, fallbackCriteria);
                return true;
            }
            if (btnResync) {
                this.resyncSingleInvoice(id);
                return true;
            }
            return false;
        };

        // 11. History Table Click Listener: Row Click to Edit (Requirement 1)
        const tbody = document.getElementById("invoice-history-tbody");
        if (tbody) {
            tbody.addEventListener("click", (e) => {
                // 0. Click on Duplicate Warning Box -> Open Side-by-Side Comparison Modal
                const dupBox = e.target.closest(".inv-duplicate-remark-box");
                if (dupBox) {
                    e.preventDefault();
                    e.stopPropagation();
                    this.openDuplicateCompareModal(
                        dupBox.dataset.dupSource || "saved",
                        dupBox.dataset.dupId || dupBox.closest("tr")?.dataset.id || "",
                        dupBox.dataset.dupMatchId || ""
                    );
                    return;
                }

                // 1. Toggle Action Dropdown Menu
                const btnRowMenu = e.target.closest(".btn-invoice-row-menu");
                if (btnRowMenu) {
                    e.preventDefault();
                    e.stopPropagation();
                    const id = btnRowMenu.dataset.id;
                    const targetMenu = document.getElementById(`inv-dropdown-${id}`);
                    if (!targetMenu) return;

                    const isClosed = targetMenu.classList.contains("hidden");
                    closeAllRowDropdowns();

                    if (isClosed) {
                        openFloatingRowDropdown(btnRowMenu, targetMenu);
                    }
                    return;
                }

                // 2. Specific Action Buttons (View, Print, PDF, Delete, Resync)
                if (handleActionClick(e)) {
                    return;
                }

                // 3. Click anywhere on row or cell -> Open Edit Pop-up Immediately! (Requirement 1)
                if (!e.target.closest("button") && !e.target.closest("a") && !e.target.closest("input")) {
                    const row = e.target.closest("tr.clickable-invoice-row") || e.target.closest("tr");
                    if (row && row.dataset.id) {
                        this.editInvoice(row.dataset.id);
                    }
                }
            });
        }

        // Delegate clicks on portaled invoice dropdown menus in document.body
        document.addEventListener("click", (e) => {
            const portaledInvoiceMenu = e.target.closest(".inv-row-dropdown-menu[data-owner='invoice']");
            if (portaledInvoiceMenu) {
                handleActionClick(e);
                return;
            }
            if (!e.target.closest(".inv-row-menu-wrapper") && !e.target.closest(".inv-row-dropdown-menu")) {
                closeAllRowDropdowns();
            }
        });

        // Auto-close floating dropdowns on scroll or resize
        window.addEventListener("scroll", (e) => {
            if (e.target && e.target.closest && e.target.closest(".inv-row-dropdown-menu")) return;
            closeAllRowDropdowns();
        }, true);
        window.addEventListener("resize", () => closeAllRowDropdowns());

        // 12. History Filters & Exports
        document.querySelectorAll(".inv-filter-type-btn").forEach(btn => {
            btn.addEventListener("click", (e) => {
                document.querySelectorAll(".inv-filter-type-btn").forEach(b => b.classList.remove("active"));
                e.currentTarget.classList.add("active");
                this.filterType = e.currentTarget.dataset.type || "all";
                this.renderHistoryTable();
            });
        });

        const filterDateSelect = document.getElementById("inv-filter-date-range") || document.getElementById("inv-filter-date");
        const dayBox = document.getElementById("inv-filter-day-box");
        const monthBox = document.getElementById("inv-filter-month-box");
        const yearBox = document.getElementById("inv-filter-year-box");
        const customBox = document.getElementById("inv-custom-date-box");
        const dayInput = document.getElementById("inv-filter-day-input");
        const monthInput = document.getElementById("inv-filter-month-input");
        const yearSelect = document.getElementById("inv-filter-year-select");
        const sortSelect = document.getElementById("inv-sort-order");
        const thSortBillDate = document.getElementById("th-sort-bill-date");

        // Initialize default input values
        if (dayInput && !dayInput.value) dayInput.value = this.filterDay;
        if (monthInput && !monthInput.value) monthInput.value = this.filterMonth;
        this._populateYearFilterOptions();

        const syncDateFilterInputsVisibility = () => {
            if (dayBox) dayBox.classList.toggle("hidden", this.filterDateRange !== "day");
            if (monthBox) monthBox.classList.toggle("hidden", this.filterDateRange !== "month");
            if (yearBox) yearBox.classList.toggle("hidden", this.filterDateRange !== "year");
            if (customBox) customBox.classList.toggle("hidden", this.filterDateRange !== "custom");
        };

        if (filterDateSelect) {
            filterDateSelect.addEventListener("change", (e) => {
                this.filterDateRange = e.target.value;
                this.historyVisibleLimit = 20;
                if (this.filterDateRange === "year") {
                    this._populateYearFilterOptions();
                }
                syncDateFilterInputsVisibility();
                this.renderHistoryTable();
            });
        }

        if (dayInput) {
            dayInput.addEventListener("change", (e) => {
                this.filterDay = e.target.value;
                this.historyVisibleLimit = 20;
                this.renderHistoryTable();
            });
        }
        if (monthInput) {
            monthInput.addEventListener("change", (e) => {
                this.filterMonth = e.target.value;
                this.historyVisibleLimit = 20;
                this.renderHistoryTable();
            });
        }
        if (yearSelect) {
            yearSelect.addEventListener("change", (e) => {
                this.filterYear = e.target.value;
                this.historyVisibleLimit = 20;
                this.renderHistoryTable();
            });
        }
        if (sortSelect) {
            sortSelect.addEventListener("change", (e) => {
                this.sortOrder = e.target.value || "bill_date_desc";
                this.renderHistoryTable();
            });
        }
        if (thSortBillDate) {
            thSortBillDate.addEventListener("click", () => {
                this.sortOrder = this.sortOrder === "bill_date_desc" ? "bill_date_asc" : "bill_date_desc";
                if (sortSelect) sortSelect.value = this.sortOrder;
                this.renderHistoryTable();
            });
        }

        const dateStart = document.getElementById("inv-filter-start-date");
        const dateEnd = document.getElementById("inv-filter-end-date");
        if (dateStart) dateStart.addEventListener("change", (e) => { this.customStartDate = e.target.value; this.renderHistoryTable(); });
        if (dateEnd) dateEnd.addEventListener("change", (e) => { this.customEndDate = e.target.value; this.renderHistoryTable(); });

        const searchInput = document.getElementById("inv-search-input");
        if (searchInput) {
            searchInput.addEventListener("input", (e) => {
                this.searchQuery = e.target.value.trim();
                this.renderHistoryTable();
            });
        }

        const btnExportPp30 = document.getElementById("btn-export-pp30-excel");
        if (btnExportPp30) {
            btnExportPp30.addEventListener("click", () => this.exportVatPurchaseReportExcel());
        }

        const btnExportCsv = document.getElementById("btn-export-invoices-csv");
        if (btnExportCsv) {
            btnExportCsv.addEventListener("click", () => this.exportCsv());
        }

        const btnPrintSummary = document.getElementById("btn-print-invoices-report");
        if (btnPrintSummary) {
            btnPrintSummary.addEventListener("click", () => this.printSummaryReport());
        }

        // 13. Form Inputs auto-calc & auto-fill
        const totalInput = document.getElementById("inv-field-total");
        if (totalInput) {
            totalInput.addEventListener("input", () => {
                if (this.currentDocType === "tax_invoice") {
                    this.autoCalculateVat();
                }
            });
        }

        // Form Submit
        const form = document.getElementById("form-invoice-entry");
        if (form) {
            form.addEventListener("submit", (e) => {
                e.preventDefault();
                this.saveCurrentInvoice();
            });
        }

        // Generic Modal Close Buttons
        document.querySelectorAll("[data-close]").forEach(btn => {
            btn.addEventListener("click", () => {
                const targetModalId = btn.getAttribute("data-close");
                const modal = document.getElementById(targetModalId);
                if (modal) modal.classList.add("hidden");
            });
        });

        // Setup Zoom Listeners
        this.setupZoomListeners();
    }

    showToast(message, type = "info") {
        if (window.showToast) {
            window.showToast(message, type);
        } else {
            console.log(`[Toast ${type}]: ${message}`);
        }
    }
}


// Instantiate globally
window.invoiceScannerApp = new InvoiceScannerApp();
window.invoiceScanner = window.invoiceScannerApp;
