/**
 * SMART POS - ACCOUNTING MASTER LEDGER MODULE (js/accounting-ledger.js)
 * เชื่อมโยงกับ Google Sheets หน้า "รายการบัญชี" (Master General Ledger)
 * 
 * รองรับการบันทึกรายการบัญชีครบวงจร:
 * 1. รายจ่าย (Expense) - สลิปโอนจ่าย, ค่าวัตถุดิบ, ค่าใช้จ่ายประจำ
 * 2. รายรับ (Income) - รายได้พิเศษ, ดอกเบี้ย, เงินรับเข้า
 * 3. โอนเข้าบัญชี (Transfer) - โอนเงินสดหน้าร้านเข้าธนาคาร, ย้ายเงินระหว่างบัญชี
 * 
 * พร้อมระบบอัพโหลดสลิป/เอกสาร, สแกนรูปด้วย AI Gemini Vision, ซิงค์ Google Sheets แบบสองทาง
 */

class AccountingLedgerApp {
    constructor() {
        this.geminiStorageKey = "SMART_POS_GEMINI_API_KEY";
        this.geminiModelKey = "SMART_POS_GEMINI_MODEL";

        // Form State
        this.currentCategory = "expense"; // 'expense' | 'income' | 'transfer'
        this.currentType = "transfer";     // 'transfer' | 'cash' | 'credit'
        this.currentImageData = null;      // Base64 string
        this.originalImageData = null;     // Unfiltered base64
        this.isDocScannerMode = false;
        this.editingEntryId = null;        // null if new, id if editing
        this.isScanning = false;
        this.userModifiedDate = false;     // Track if user manually changed the date field
        this.lastDefaultDateStr = "";
        this.clockIntervalId = null;

        // Table Filter State
        this.filterCategory = "all";       // 'all' | 'income' | 'expense' | 'transfer'
        this.filterDateRange = "all";      // 'all' | 'today' | 'this_week' | 'month' | 'custom'
        this.customStartDate = "";
        this.customEndDate = "";
        this.searchQuery = "";
        this.weblinkMode = "cloud";
    }

    init() {
        this.bindEvents();
        this.populateBankAccounts();
        this.resetDateTimeDefaults(true);
        this.startLiveTimeClock();
        this.updateCategoryUI();
        this.updatePaymentTypeUI();
        this.renderStats();
        this.renderHistoryTable();
        this.updateApiKeyStatusUI();

        // Auto pull remote accounting entries in background after app start
        setTimeout(() => this.autoFetchRemoteEntries(false), 1200);
    }

    getGoogleSync() {
        return window.posGoogleSync || window.googleSync || null;
    }

    getApiKey() {
        return localStorage.getItem(this.geminiStorageKey) || 
               (window.posStore && window.posStore.getGeminiApiKey ? window.posStore.getGeminiApiKey() : "") || 
               (window.invoiceScannerApp ? window.invoiceScannerApp.getApiKey() : "") || 
               "";
    }

    getSelectedModel() {
        return localStorage.getItem(this.geminiModelKey) || "gemini-2.5-flash";
    }

    hasApiKey() {
        const key = this.getApiKey();
        return !!key && key.length > 10;
    }

    updateApiKeyStatusUI() {
        const badge = document.getElementById("acc-ai-api-status-badge") || document.getElementById("ai-api-status-badge");
        if (badge) {
            if (this.hasApiKey()) {
                badge.className = "badge badge-success";
                badge.innerHTML = `<i data-lucide="check-circle"></i> AI พร้อมใช้งาน (${this.getSelectedModel()})`;
            } else {
                badge.className = "badge badge-warning";
                badge.innerHTML = `<i data-lucide="alert-triangle"></i> ยังไม่ได้ตั้งค่า Gemini API Key`;
            }
            if (window.lucide) window.lucide.createIcons();
        }
    }

    // -------------------------------------------------------------------------
    // DATE & TIME & ID HELPERS
    // -------------------------------------------------------------------------
    getCurrentDateTimeStrings() {
        const now = new Date();
        const yyyy = now.getFullYear();
        const mm = String(now.getMonth() + 1).padStart(2, "0");
        const dd = String(now.getDate()).padStart(2, "0");
        const hh = String(now.getHours()).padStart(2, "0");
        const min = String(now.getMinutes()).padStart(2, "0");
        const ss = String(now.getSeconds()).padStart(2, "0");
        return {
            dateStr: `${yyyy}-${mm}-${dd}`,
            timeStr: `${hh}:${min}:${ss}`
        };
    }

    resetDateTimeDefaults(forceDate = true) {
        const dateInput = document.getElementById("acc-field-date");
        const timeInput = document.getElementById("acc-field-time");
        const docNoInput = document.getElementById("acc-field-docnumber");

        const { dateStr, timeStr } = this.getCurrentDateTimeStrings();

        if (dateInput) {
            dateInput.readOnly = false;
            dateInput.disabled = false;
            if (forceDate || !dateInput.value || (!this.userModifiedDate && !this.editingEntryId)) {
                dateInput.value = dateStr;
                this.lastDefaultDateStr = dateStr;
                this.userModifiedDate = false;
            }
        }
        if (timeInput) {
            timeInput.readOnly = true;
            timeInput.value = timeStr;
        }
        if (docNoInput && (!docNoInput.value || forceDate)) {
            docNoInput.value = this.generateDocNumber();
        }
    }

    startLiveTimeClock() {
        if (this.clockIntervalId) clearInterval(this.clockIntervalId);
        this.clockIntervalId = setInterval(() => {
            const { dateStr, timeStr } = this.getCurrentDateTimeStrings();
            const timeInput = document.getElementById("acc-field-time");
            if (timeInput) {
                timeInput.readOnly = true;
                timeInput.value = timeStr;
            }
            const dateInput = document.getElementById("acc-field-date");
            if (dateInput && !this.editingEntryId && !this.userModifiedDate) {
                if (!dateInput.value || (this.lastDefaultDateStr && dateInput.value === this.lastDefaultDateStr && this.lastDefaultDateStr !== dateStr)) {
                    dateInput.value = dateStr;
                    this.lastDefaultDateStr = dateStr;
                }
            }
        }, 1000);
    }

    generateDocNumber() {
        const now = new Date();
        const y = String(now.getFullYear()).slice(-2);
        const m = String(now.getMonth() + 1).padStart(2, "0");
        const d = String(now.getDate()).padStart(2, "0");
        const rand = Math.floor(100 + Math.random() * 900);
        return `ACC-${y}${m}${d}-${rand}`;
    }

    formatThaiDate(dateStr) {
        if (!dateStr) return "";
        try {
            const parts = dateStr.split("-");
            if (parts.length === 3) {
                const y = parseInt(parts[0], 10) + 543;
                const m = parseInt(parts[1], 10);
                const d = parseInt(parts[2], 10);
                return `${d}/${m}/${y}`;
            }
        } catch (e) {}
        return dateStr;
    }

    // -------------------------------------------------------------------------
    // BANK ACCOUNTS DROPDOWN
    // -------------------------------------------------------------------------
    populateBankAccounts() {
        const srcSelect = document.getElementById("acc-field-bank-account");
        const dstSelect = document.getElementById("acc-field-dest-bank-account");
        if (!srcSelect) return;

        const accounts = (window.posStore && typeof window.posStore.getShopBankAccounts === "function") 
            ? window.posStore.getShopBankAccounts() 
            : [];

        let optionsHtml = "";
        if (accounts.length === 0) {
            optionsHtml = `
                <option value="bank_default" data-bank="กสิกร" data-acc="186-1-35369-5" data-name="MAKE by Kbank" selected>
                    MAKE by Kbank (186-1-35369-5)
                </option>
            `;
        } else {
            optionsHtml = accounts.map((acc, idx) => `
                <option value="${acc.id || idx}" 
                        data-bank="${acc.bankName || ''}" 
                        data-acc="${acc.accountNumber || ''}" 
                        data-name="${acc.accountName || ''}" 
                        ${acc.isDefaultIncome || idx === 0 ? 'selected' : ''}>
                    ${acc.accountName} - ${acc.bankName} (${acc.accountNumber})
                </option>
            `).join("");
        }

        srcSelect.innerHTML = optionsHtml;
        if (dstSelect) {
            dstSelect.innerHTML = optionsHtml;
            if (accounts.length > 1 && dstSelect.options.length > 1) {
                dstSelect.selectedIndex = 1;
            }
        }
    }

    // -------------------------------------------------------------------------
    // EVENT BINDINGS
    // -------------------------------------------------------------------------
    bindEvents() {
        // Track manual user edits on Date input (editable default = today)
        const dateInputEl = document.getElementById("acc-field-date");
        if (dateInputEl) {
            dateInputEl.addEventListener("input", () => {
                this.userModifiedDate = true;
            });
            dateInputEl.addEventListener("change", () => {
                this.userModifiedDate = true;
            });
        }

        // Refresh default date & live time whenever user navigates to Accounting view
        document.querySelectorAll('[data-target="view-accounting"]').forEach(navBtn => {
            navBtn.addEventListener("click", () => {
                if (!this.editingEntryId && !this.userModifiedDate) {
                    const { dateStr, timeStr } = this.getCurrentDateTimeStrings();
                    const dEl = document.getElementById("acc-field-date");
                    const tEl = document.getElementById("acc-field-time");
                    if (dEl) {
                        dEl.value = dateStr;
                        this.lastDefaultDateStr = dateStr;
                    }
                    if (tEl) tEl.value = timeStr;
                }
            });
        });

        // 1. Category Switcher Tabs (รายรับ, รายจ่าย, โอนเข้าบัญชี)
        document.querySelectorAll(".acc-category-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                const cat = btn.getAttribute("data-category");
                this.setCategory(cat);
            });
        });

        // 2. Payment Type Radio Cards (เงินโอน, เงินสด, บัตรเครดิต)
        document.querySelectorAll(".acc-radio-card").forEach(card => {
            card.addEventListener("click", () => {
                const radio = card.querySelector("input[type='radio']");
                if (radio) {
                    radio.checked = true;
                    this.setType(radio.value);
                }
            });
        });

        // 3. Quick Suggestion Tag Chips
        document.querySelectorAll(".acc-tag-chip").forEach(chip => {
            chip.addEventListener("click", () => {
                const text = chip.getAttribute("data-tag") || chip.textContent.trim();
                const titleInput = document.getElementById("acc-field-title");
                if (titleInput) {
                    titleInput.value = text;
                    titleInput.focus();
                }
            });
        });

        // 4. Random Doc Number Button
        const btnGenDoc = document.getElementById("btn-acc-gen-docnumber");
        if (btnGenDoc) {
            btnGenDoc.addEventListener("click", () => {
                const docInput = document.getElementById("acc-field-docnumber");
                if (docInput) docInput.value = this.generateDocNumber();
            });
        }

        // 5. Image Upload & Camera
        const fileInput = document.getElementById("acc-file-input");
        const cameraInput = document.getElementById("acc-camera-input");
        const dropZone = document.getElementById("acc-drop-zone");
        const btnCamera = document.getElementById("btn-acc-camera");

        if (btnCamera && cameraInput) {
            btnCamera.addEventListener("click", () => cameraInput.click());
        }

        if (fileInput) {
            fileInput.addEventListener("change", (e) => {
                if (e.target.files && e.target.files[0]) this.handleImageFile(e.target.files[0]);
            });
        }

        if (cameraInput) {
            cameraInput.addEventListener("change", (e) => {
                if (e.target.files && e.target.files[0]) this.handleImageFile(e.target.files[0]);
            });
        }

        if (dropZone) {
            dropZone.addEventListener("dragover", (e) => {
                e.preventDefault();
                dropZone.classList.add("dragover");
            });
            dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragover"));
            dropZone.addEventListener("drop", (e) => {
                e.preventDefault();
                dropZone.classList.remove("dragover");
                if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                    this.handleImageFile(e.dataTransfer.files[0]);
                }
            });
        }

        // 6. Image Action Controls
        const btnClearImg = document.getElementById("btn-acc-clear-image");
        if (btnClearImg) btnClearImg.addEventListener("click", () => this.clearImage());

        const btnDocScan = document.getElementById("btn-acc-toggle-doc-scanner");
        if (btnDocScan) btnDocScan.addEventListener("click", () => this.toggleDocScannerFilter());

        const btnAiScan = document.getElementById("btn-acc-trigger-ai-scan");
        if (btnAiScan) btnAiScan.addEventListener("click", () => this.scanImageWithAi());

        const btnDownloadImg = document.getElementById("btn-acc-download-current-img");
        if (btnDownloadImg) btnDownloadImg.addEventListener("click", () => this.downloadCurrentScannedImage());

        // 7. Form Actions
        const form = document.getElementById("form-accounting-entry");
        if (form) {
            form.addEventListener("submit", (e) => {
                e.preventDefault();
                this.saveEntryFromForm();
            });
        }

        const btnReset = document.getElementById("btn-acc-reset-form");
        if (btnReset) btnReset.addEventListener("click", () => this.resetForm());

        // 8. Filters and Search in Table
        const searchInput = document.getElementById("acc-search-input");
        if (searchInput) {
            searchInput.addEventListener("input", (e) => {
                this.searchQuery = e.target.value.trim().toLowerCase();
                this.renderHistoryTable();
            });
        }

        document.querySelectorAll(".acc-filter-cat-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                document.querySelectorAll(".acc-filter-cat-btn").forEach(b => b.classList.remove("active"));
                btn.classList.add("active");
                this.filterCategory = btn.getAttribute("data-category") || "all";
                this.renderHistoryTable();
            });
        });

        const dateRangeSelect = document.getElementById("acc-filter-date-range");
        if (dateRangeSelect) {
            dateRangeSelect.addEventListener("change", (e) => {
                this.filterDateRange = e.target.value;
                const customDatesWrapper = document.getElementById("acc-custom-date-wrapper");
                if (customDatesWrapper) {
                    customDatesWrapper.classList.toggle("hidden", this.filterDateRange !== "custom");
                }
                this.renderHistoryTable();
            });
        }

        const customStart = document.getElementById("acc-custom-start-date");
        const customEnd = document.getElementById("acc-custom-end-date");
        if (customStart && customEnd) {
            const handleCustomDate = () => {
                this.customStartDate = customStart.value;
                this.customEndDate = customEnd.value;
                if (this.filterDateRange === "custom") this.renderHistoryTable();
            };
            customStart.addEventListener("change", handleCustomDate);
            customEnd.addEventListener("change", handleCustomDate);
        }

        // 9. Top Action Buttons
        const btnFetchSheets = document.getElementById("btn-fetch-accounting-sheets");
        if (btnFetchSheets) {
            btnFetchSheets.addEventListener("click", () => this.autoFetchRemoteEntries(true));
        }

        const btnSyncAll = document.getElementById("btn-sync-all-accounting-google");
        if (btnSyncAll) {
            btnSyncAll.addEventListener("click", () => this.syncAllUnsyncedToGoogle());
        }

        const btnFixColumns = document.getElementById("btn-fix-accounting-sheet-columns");
        if (btnFixColumns) {
            btnFixColumns.addEventListener("click", () => this.setupSheetColumns());
        }

        const btnExportCsv = document.getElementById("btn-export-accounting-csv");
        if (btnExportCsv) {
            btnExportCsv.addEventListener("click", () => this.exportCsv());
        }

        const btnPrintReport = document.getElementById("btn-print-accounting-report");
        if (btnPrintReport) {
            btnPrintReport.addEventListener("click", () => this.printReport());
        }

        const btnMobileQr = document.getElementById("btn-open-acc-mobile-qr");
        if (btnMobileQr) {
            btnMobileQr.addEventListener("click", () => this.openMobileWebLinkModal());
        }

        // Mobile Weblink Mode Buttons & Controls
        document.getElementById("btn-acc-mode-cloud-online")?.addEventListener("click", () => {
            const syncObj = this.getGoogleSync();
            const rawGas = (syncObj && typeof syncObj.getScriptUrl === "function") ? syncObj.getScriptUrl() : "";
            if (!rawGas) {
                alert("กรุณาตั้งค่า Google Apps Script Web App URL ก่อนใช้งานโหมดคลาวด์");
                return;
            }
            this.openMobileWebLinkModal(null, "cloud");
        });

        document.getElementById("btn-acc-mode-local-wifi")?.addEventListener("click", () => {
            this.openMobileWebLinkModal(null, "local");
        });

        document.getElementById("btn-acc-refresh-weblink-ip")?.addEventListener("click", () => {
            const customIp = document.getElementById("acc-mobile-weblink-custom-ip")?.value || "";
            this.openMobileWebLinkModal(customIp, "local");
            if (window.showToast) window.showToast(`อัปเดต IP: ${customIp} เรียบร้อยแล้ว`, "success");
        });

        document.getElementById("acc-mobile-weblink-custom-ip")?.addEventListener("keyup", (e) => {
            if (e.key === "Enter") {
                this.openMobileWebLinkModal(e.target.value, "local");
                if (window.showToast) window.showToast(`อัปเดต IP: ${e.target.value} เรียบร้อยแล้ว`, "success");
            }
        });

        document.getElementById("btn-acc-copy-mobile-weblink")?.addEventListener("click", () => {
            const input = document.getElementById("acc-mobile-weblink-input");
            if (input && input.value) {
                navigator.clipboard.writeText(input.value).then(() => {
                    alert("คัดลอกลิงก์ WebLink สำเร็จแล้ว!");
                }).catch(() => {
                    input.select();
                    document.execCommand("copy");
                    alert("คัดลอกลิงก์ WebLink สำเร็จแล้ว!");
                });
            }
        });
    }

    // -------------------------------------------------------------------------
    // CATEGORY & PAYMENT TYPE SWITCHING
    // -------------------------------------------------------------------------
    setCategory(cat) {
        this.currentCategory = cat;
        this.updateCategoryUI();
    }

    updateCategoryUI() {
        document.querySelectorAll(".acc-category-btn").forEach(btn => {
            const match = btn.getAttribute("data-category") === this.currentCategory;
            btn.classList.toggle("active", match);
        });

        const destAccountGrp = document.getElementById("acc-group-dest-bank-account");
        const submitBtn = document.getElementById("btn-save-accounting-entry");
        const cardTitle = document.getElementById("acc-entry-card-title-text");

        if (this.currentCategory === "expense") {
            if (destAccountGrp) destAccountGrp.classList.add("hidden");
            if (submitBtn) {
                submitBtn.className = "btn btn-danger btn-lg";
                submitBtn.innerHTML = `<i data-lucide="cloud-upload"></i> บันทึก 'รายจ่าย' & ซิงค์ Sheet`;
            }
            if (cardTitle) cardTitle.textContent = "ลงบันทึก: รายจ่าย (Expense Entry)";
        } else if (this.currentCategory === "income") {
            if (destAccountGrp) destAccountGrp.classList.add("hidden");
            if (submitBtn) {
                submitBtn.className = "btn btn-success btn-lg";
                submitBtn.innerHTML = `<i data-lucide="cloud-upload"></i> บันทึก 'รายรับ' & ซิงค์ Sheet`;
            }
            if (cardTitle) cardTitle.textContent = "ลงบันทึก: รายรับ (Income Entry)";
        } else if (this.currentCategory === "transfer") {
            if (destAccountGrp) destAccountGrp.classList.remove("hidden");
            if (submitBtn) {
                submitBtn.className = "btn btn-primary btn-lg";
                submitBtn.innerHTML = `<i data-lucide="cloud-upload"></i> บันทึก 'โอนเข้าบัญชี' & ซิงค์ Sheet`;
            }
            if (cardTitle) cardTitle.textContent = "ลงบันทึก: โอนเข้าบัญชี (Account Transfer)";
        }

        if (window.lucide) window.lucide.createIcons();
    }

    setType(type) {
        this.currentType = type;
        this.updatePaymentTypeUI();
    }

    updatePaymentTypeUI() {
        document.querySelectorAll(".acc-radio-card").forEach(card => {
            const radio = card.querySelector("input[type='radio']");
            if (radio) {
                const isActive = radio.value === this.currentType;
                card.classList.toggle("active", isActive);
                if (isActive) radio.checked = true;
            }
        });

        const bankAccountGrp = document.getElementById("acc-group-bank-account");
        if (bankAccountGrp) {
            bankAccountGrp.classList.toggle("hidden", this.currentType === "cash");
        }
    }

    // -------------------------------------------------------------------------
    // IMAGE HANDLING & CAMERA & DOCUMENT SCANNER
    // -------------------------------------------------------------------------
    async handleImageFile(file) {
        if (!file) return;
        if (!file.type.startsWith("image/")) {
            alert("กรุณาเลือกไฟล์รูปภาพเท่านั้น (JPG, PNG, WEBP)");
            return;
        }

        const overlay = document.getElementById("acc-scan-loading-overlay");
        if (overlay) overlay.classList.remove("hidden");

        this.activeScanPromise = (async () => {
            try {
                const rawBase64 = await this.compressImage(file, 1400, 0.90);
                this.originalImageData = rawBase64;
                this.showImagePreview(rawBase64);

                // Preserve original crisp image directly
                this.scannedImageData = rawBase64;
                this.currentImageData = rawBase64;
                this.isDocScannerMode = false;
                this.showImagePreview(rawBase64);

                if (this.getApiKey() && this.getApiKey().length > 10) {
                    await this.scanImageWithAi();
                }
            } catch (err) {
                console.error("Image loading error:", err);
                alert("ไม่สามารถประมวลผลรูปภาพได้: " + err.message);
            } finally {
                if (overlay && !this.isScanning) overlay.classList.add("hidden");
            }
        })();

        await this.activeScanPromise;
    }

    compressImage(file, maxDimension = 1600, quality = 0.88) {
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
                    ctx.drawImage(img, 0, 0, width, height);

                    const compressedBase64 = canvas.toDataURL("image/jpeg", quality);
                    resolve(compressedBase64);
                };
                img.onerror = reject;
                img.src = e.target.result;
            };
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
    }

    showImagePreview(base64) {
        const previewBox = document.getElementById("acc-image-preview-box");
        const emptyState = document.getElementById("acc-upload-empty-state");
        const previewImg = document.getElementById("acc-preview-img");
        const toolbar = document.getElementById("acc-preview-actions");

        if (previewImg) previewImg.src = base64;
        if (previewBox) previewBox.classList.remove("hidden");
        if (emptyState) emptyState.classList.add("hidden");
        if (toolbar) toolbar.classList.remove("hidden");
        if (window.lucide) window.lucide.createIcons();
    }

    clearImage() {
        this.currentImageData = null;
        this.originalImageData = null;
        this.isDocScannerMode = false;

        const previewBox = document.getElementById("acc-image-preview-box");
        const emptyState = document.getElementById("acc-upload-empty-state");
        const previewImg = document.getElementById("acc-preview-img");
        const toolbar = document.getElementById("acc-preview-actions");
        const fileInput = document.getElementById("acc-file-input");
        const cameraInput = document.getElementById("acc-camera-input");

        if (previewImg) previewImg.src = "";
        if (previewBox) previewBox.classList.add("hidden");
        if (emptyState) emptyState.classList.remove("hidden");
        if (toolbar) toolbar.classList.add("hidden");
        if (fileInput) fileInput.value = "";
        if (cameraInput) cameraInput.value = "";
    }

    async toggleDocScannerFilter() {
        if (!this.originalImageData) return;
        const btn = document.getElementById("btn-acc-toggle-doc-scanner");

        if (this.isDocScannerMode) {
            this.currentImageData = this.originalImageData;
            this.isDocScannerMode = false;
            if (btn) {
                btn.classList.remove("btn-info");
                btn.classList.add("btn-outline-info");
                btn.innerHTML = `<i data-lucide="image"></i> รูปต้นฉบับ (คลิกเพื่อสแกนตัดขอบ)`;
            }
        } else {
            const scannerInstance = window.invoiceScannerApp || window.invoiceScanner;
            if (!this.scannedImageData && scannerInstance && typeof scannerInstance.applyDocumentScannerFilter === "function") {
                this.scannedImageData = await scannerInstance.applyDocumentScannerFilter(this.originalImageData);
            }
            this.currentImageData = this.scannedImageData || this.originalImageData;
            this.isDocScannerMode = true;
            if (btn) {
                btn.classList.remove("btn-outline-info");
                btn.classList.add("btn-info");
                btn.innerHTML = `<i data-lucide="scan-line"></i> ✨ สแกนตัดขอบ+ลบนิ้วมือ (เปิดอยู่)`;
            }
        }
        const previewImg = document.getElementById("acc-preview-img");
        if (previewImg) previewImg.src = this.currentImageData;
        if (window.lucide) window.lucide.createIcons();
    }

    downloadCurrentScannedImage() {
        if (!this.currentImageData) return;
        const docNo = document.getElementById("acc-field-docnumber")?.value || "slip";
        const date = document.getElementById("acc-field-date")?.value || "date";
        const a = document.createElement("a");
        a.href = this.currentImageData;
        a.download = `Slip_${docNo}_${date}.jpg`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    }

    // -------------------------------------------------------------------------
    // AI VISION OCR FOR SLIPS & RECEIPTS
    // -------------------------------------------------------------------------
    async scanImageWithAi() {
        if (!this.currentImageData) {
            alert("กรุณาอัพโหลดรูปภาพสลิปหรือเอกสารก่อนทำการสแกน");
            return;
        }

        const apiKey = this.getApiKey();
        if (!apiKey || apiKey.length < 10) {
            alert("กรุณาระบุ Google Gemini API Key ในการตั้งค่าก่อนใช้งาน AI สแกนเอกสาร");
            return;
        }

        const overlay = document.getElementById("acc-scan-loading-overlay");
        const btnAi = document.getElementById("btn-acc-trigger-ai-scan");
        if (overlay) overlay.classList.remove("hidden");
        if (btnAi) btnAi.disabled = true;
        this.isScanning = true;

        try {
            const cleanBase64 = this.currentImageData.replace(/^data:image\/\w+;base64,/, "");
            const modelName = this.getSelectedModel();
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;

            const systemPrompt = `
คุณเป็นผู้เชี่ยวชาญ AI OCR ตรวจสอบสลิปโอนเงินธนาคารไทย (Bank Transfer Slip), ใบเสร็จรับเงิน, และเอกสารทางการเงิน
หน้าที่ของคุณคืออ่านรูปภาพสลิปหรือเอกสาร แล้วส่งผลลัพธ์เป็น JSON Object เดียวเท่านั้น ห้ามใส่เครื่องหมาย markdown หรือ code fence ใดๆ

โครงสร้าง JSON ที่ต้องการ:
{
  "category": "expense" | "income" | "transfer",
  "type": "transfer" | "cash",
  "date": "YYYY-MM-DD",
  "time": "HH:MM:SS",
  "docNumber": "เลขที่อ้างอิง หรือ Transaction ID หรือ Slip Ref",
  "title": "ชื่อรายการ / ผู้รับโอน / บันทึกช่วยจำ / รายละเอียดสลิป",
  "totalAmount": 0.00,
  "sourceBank": "ชื่อธนาคารต้นทาง เช่น กสิกร, ไทยพาณิชย์, กรุงไทย (ถ้ามี)",
  "sourceAccount": "เลขบัญชีต้นทาง (ถ้ามี)",
  "destBank": "ชื่อธนาคารปลายทาง (ถ้ามี)",
  "destAccount": "เลขบัญชีปลายทาง (ถ้ามี)",
  "notes": "หมายเหตุหรือบันทึกช่วยจำบนสลิป"
}
`;

            const requestBody = {
                contents: [
                    {
                        parts: [
                            { text: systemPrompt },
                            {
                                inline_data: {
                                    mime_type: "image/jpeg",
                                    data: cleanBase64
                                }
                            }
                        ]
                    }
                ],
                generationConfig: {
                    temperature: 0.1,
                    maxOutputTokens: 1024
                }
            };

            const resp = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(requestBody)
            });

            if (!resp.ok) {
                const errJson = await resp.json().catch(() => ({}));
                throw new Error(errJson.error?.message || `HTTP ${resp.status}`);
            }

            const resData = await resp.json();
            const textResponse = resData.candidates?.[0]?.content?.parts?.[0]?.text || "";
            const cleanJsonText = textResponse.replace(/```json/gi, "").replace(/```/g, "").trim();
            const parsed = JSON.parse(cleanJsonText);

            this.applyAiExtractedData(parsed);

            if (window.showToast) {
                window.showToast("AI อ่านข้อมูลสลิป/เอกสารสำเร็จ! ตรวจสอบข้อมูลก่อนบันทึก", "success", 3500);
            }
        } catch (err) {
            console.error("AI Scan Error:", err);
            alert("เกิดข้อผิดพลาดในการสแกนด้วย AI: " + err.message);
        } finally {
            if (overlay) overlay.classList.add("hidden");
            if (btnAi) btnAi.disabled = false;
            this.isScanning = false;
            if (window.lucide) window.lucide.createIcons();
        }
    }

    applyAiExtractedData(ai) {
        if (!ai) return;

        // Date defaults to current date (editable by user); only populate if empty
        const dateInput = document.getElementById("acc-field-date");
        if (dateInput && !dateInput.value) {
            const { dateStr } = this.getCurrentDateTimeStrings();
            dateInput.value = dateStr;
        }

        // Time is fixed to the current time when saving (do NOT overwrite with slip time)
        const timeInput = document.getElementById("acc-field-time");
        if (timeInput) {
            const { timeStr } = this.getCurrentDateTimeStrings();
            timeInput.value = timeStr;
        }

        if (ai.docNumber) {
            const docInput = document.getElementById("acc-field-docnumber");
            if (docInput) docInput.value = ai.docNumber;
        }

        if (ai.title) {
            const titleInput = document.getElementById("acc-field-title");
            if (titleInput) titleInput.value = ai.title;
        }

        if (ai.totalAmount && Number(ai.totalAmount) > 0) {
            const amtInput = document.getElementById("acc-field-amount");
            if (amtInput) amtInput.value = Number(ai.totalAmount).toFixed(2);
        }

        if (ai.notes) {
            const notesInput = document.getElementById("acc-field-notes");
            if (notesInput) {
                notesInput.value = notesInput.value ? (notesInput.value + " | " + ai.notes) : ai.notes;
            }
        }

        if (ai.category && ["income", "expense", "transfer"].includes(ai.category)) {
            this.setCategory(ai.category);
        }
        if (ai.type && ["transfer", "cash"].includes(ai.type)) {
            this.setType(ai.type);
        }
    }

    // -------------------------------------------------------------------------
    // FORM SAVE & STORE & SYNC
    // -------------------------------------------------------------------------
    async saveEntryFromForm() {
        if (this.activeScanPromise) {
            try {
                await this.activeScanPromise;
            } catch (e) {
                console.warn("Active scan wait warning:", e);
            }
        }
        this.currentImageData = this.originalImageData || this.currentImageData || "";

        const dateInput = document.getElementById("acc-field-date");
        const timeInput = document.getElementById("acc-field-time");
        const docNoInput = document.getElementById("acc-field-docnumber");
        const titleInput = document.getElementById("acc-field-title");
        const amtInput = document.getElementById("acc-field-amount");
        const notesInput = document.getElementById("acc-field-notes");
        const bankSelect = document.getElementById("acc-field-bank-account");
        const destBankSelect = document.getElementById("acc-field-dest-bank-account");

        const { dateStr: currentSaveDate, timeStr: currentSaveTime } = this.getCurrentDateTimeStrings();
        const rawDate = (dateInput && dateInput.value.trim()) ? dateInput.value.trim() : currentSaveDate;
        // Time is fixed to the current time at the moment of saving
        const time = currentSaveTime;
        if (timeInput) timeInput.value = currentSaveTime;
        const docNumber = docNoInput ? docNoInput.value.trim() : this.generateDocNumber();
        const title = titleInput ? titleInput.value.trim() : "";
        const amount = amtInput ? parseFloat(amtInput.value) : 0;
        const notes = notesInput ? notesInput.value.trim() : "";

        if (!rawDate) {
            alert("กรุณาระบุวันที่เกิดรายการ");
            if (dateInput) dateInput.focus();
            return;
        }

        if (!title) {
            alert("กรุณากรอกชื่อรายการ / คำอธิบาย");
            if (titleInput) titleInput.focus();
            return;
        }

        if (isNaN(amount) || amount <= 0) {
            alert("กรุณาระบุจำนวนเงินที่ถูกต้อง (มากกว่า 0)");
            if (amtInput) amtInput.focus();
            return;
        }

        const catMap = {
            "income": "รายรับ",
            "expense": "รายจ่าย",
            "transfer": "โอนเข้าบัญชี"
        };
        const categoryTh = catMap[this.currentCategory] || "รายจ่าย";

        const typeMap = {
            "cash": "เงินสด",
            "transfer": "เงินโอน",
            "credit": "บัตรเครดิต"
        };
        const typeTh = typeMap[this.currentType] || "เงินโอน";

        let accountName = "";
        let bankName = "";
        let accountNumber = "";
        if (this.currentType !== "cash" && bankSelect && bankSelect.selectedOptions.length > 0) {
            const opt = bankSelect.selectedOptions[0];
            accountName = opt.getAttribute("data-name") || opt.text || "";
            bankName = opt.getAttribute("data-bank") || "";
            accountNumber = opt.getAttribute("data-acc") || "";
        }

        let destinationAccount = "";
        let destinationAccountNumber = "";
        if (this.currentCategory === "transfer" && destBankSelect && destBankSelect.selectedOptions.length > 0) {
            const dstOpt = destBankSelect.selectedOptions[0];
            destinationAccount = dstOpt.getAttribute("data-name") || dstOpt.text || "";
            destinationAccountNumber = dstOpt.getAttribute("data-acc") || "";
        }

        const cashAmount = this.currentType === "cash" ? amount : 0;
        const transferAmount = this.currentType === "transfer" ? amount : 0;
        const creditAmount = this.currentType === "credit" ? amount : 0;

        const username = (window.posStore && window.posStore.currentUser ? window.posStore.currentUser.name : "") || "แคชเชียร์";
        const uniqueId = this.editingEntryId || ("ACC_" + Date.now());

        const entry = {
            id: uniqueId,
            uniqueId: uniqueId,
            date: this.formatThaiDate(rawDate),
            rawDate: rawDate,
            time: time || new Date().toLocaleTimeString("th-TH", { hour12: false }),
            docNumber: docNumber,
            title: title,
            category: categoryTh,
            type: typeTh,
            accountName: accountName,
            bankName: bankName,
            accountNumber: accountNumber,
            destinationAccount: destinationAccount,
            destinationAccountNumber: destinationAccountNumber,
            cashAmount: cashAmount,
            transferAmount: transferAmount,
            creditAmount: creditAmount,
            totalAmount: amount,
            notes: notes,
            username: username,
            imageData: this.currentImageData || "",
            hasImage: !!this.currentImageData,
            recordedAt: new Date().toISOString(),
            googleSynced: false
        };

        if (window.posStore && typeof window.posStore.saveAccountingEntry === "function") {
            window.posStore.saveAccountingEntry(entry);
        }

        this.renderStats();
        this.renderHistoryTable();
        this.resetForm();

        if (window.showToast) {
            window.showToast(`บันทึก "${title}" (${categoryTh}) ลงระบบสำเร็จ! กำลังซิงค์คลาวด์...`, "info", 3000);
        }

        const syncObj = this.getGoogleSync();
        if (syncObj && typeof syncObj.syncAccountingEntry === "function") {
            try {
                const res = await syncObj.syncAccountingEntry(entry);
                if (res && res.status === "success") {
                    entry.googleSynced = true;
                    if (res.fileUrl) entry.imageFileUrl = res.fileUrl;
                    if (window.posStore && typeof window.posStore.saveAccountingEntry === "function") {
                        window.posStore.saveAccountingEntry(entry);
                    }
                    this.renderStats();
                    this.renderHistoryTable();
                    if (window.showToast) {
                        window.showToast("ซิงค์ข้อมูลลง Google Sheets หน้า 'รายการบัญชี' เรียบร้อยแล้ว ✅", "success", 3500);
                    }
                }
            } catch (syncErr) {
                console.warn("Sync to Google Sheets delayed/failed:", syncErr);
                if (window.showToast) {
                    window.showToast("บันทึกในเครื่องแล้ว (การซิงค์ชีตจะทำงานเมื่อออนไลน์)", "warning", 3500);
                }
            }
        }
    }

    resetForm() {
        this.editingEntryId = null;
        const form = document.getElementById("form-accounting-entry");
        if (form) form.reset();

        this.clearImage();
        this.resetDateTimeDefaults();
        this.setCategory("expense");
        this.setType("transfer");

        const submitBtn = document.getElementById("btn-save-accounting-entry");
        if (submitBtn) {
            submitBtn.className = "btn btn-danger btn-lg";
            submitBtn.innerHTML = `<i data-lucide="cloud-upload"></i> บันทึก 'รายจ่าย' & ซิงค์ Sheet`;
        }
        if (window.lucide) window.lucide.createIcons();
    }

    // -------------------------------------------------------------------------
    // STATS & TABLE RENDERING
    // -------------------------------------------------------------------------
    getFilteredEntries() {
        const entries = (window.posStore && typeof window.posStore.getAccountingEntries === "function")
            ? window.posStore.getAccountingEntries()
            : [];

        return entries.filter(item => {
            if (this.filterCategory !== "all") {
                const catMap = {
                    "income": "รายรับ",
                    "expense": "รายจ่าย",
                    "transfer": "โอนเข้าบัญชี"
                };
                if (item.category !== catMap[this.filterCategory]) return false;
            }

            if (this.filterDateRange !== "all") {
                const itemDateStr = item.rawDate || "";
                if (itemDateStr) {
                    const now = new Date();
                    const itemDate = new Date(itemDateStr);

                    if (this.filterDateRange === "today") {
                        const todayStr = now.toISOString().split("T")[0];
                        if (itemDateStr !== todayStr) return false;
                    } else if (this.filterDateRange === "this_week") {
                        const oneWeekAgo = new Date();
                        oneWeekAgo.setDate(now.getDate() - 7);
                        if (itemDate < oneWeekAgo) return false;
                    } else if (this.filterDateRange === "month") {
                        if (itemDate.getMonth() !== now.getMonth() || itemDate.getFullYear() !== now.getFullYear()) {
                            return false;
                        }
                    } else if (this.filterDateRange === "custom") {
                        if (this.customStartDate && itemDateStr < this.customStartDate) return false;
                        if (this.customEndDate && itemDateStr > this.customEndDate) return false;
                    }
                }
            }

            if (this.searchQuery) {
                const searchStr = `${item.title} ${item.docNumber} ${item.accountName} ${item.bankName} ${item.notes} ${item.uniqueId}`.toLowerCase();
                if (!searchStr.includes(this.searchQuery)) return false;
            }

            return true;
        });
    }

    renderStats() {
        const allEntries = (window.posStore && typeof window.posStore.getAccountingEntries === "function")
            ? window.posStore.getAccountingEntries()
            : [];

        let totalIncome = 0;
        let totalExpense = 0;
        let totalTransfers = 0;
        let syncedCount = 0;

        allEntries.forEach(item => {
            const amt = Number(item.totalAmount || 0);
            if (item.category === "รายรับ") {
                totalIncome += amt;
            } else if (item.category === "รายจ่าย") {
                totalExpense += amt;
            } else if (item.category === "โอนเข้าบัญชี") {
                totalTransfers += amt;
            }
            if (item.googleSynced) syncedCount++;
        });

        const netBalance = totalIncome - totalExpense;

        const elIncome = document.getElementById("stat-acc-income-amount");
        const elExpense = document.getElementById("stat-acc-expense-amount");
        const elNet = document.getElementById("stat-acc-net-amount");
        const elTransfer = document.getElementById("stat-acc-transfer-amount");
        const elSynced = document.getElementById("stat-acc-synced-count");

        if (elIncome) elIncome.textContent = `฿${totalIncome.toLocaleString("th-TH", { minimumFractionDigits: 2 })}`;
        if (elExpense) elExpense.textContent = `฿${totalExpense.toLocaleString("th-TH", { minimumFractionDigits: 2 })}`;
        if (elNet) {
            elNet.textContent = `฿${netBalance.toLocaleString("th-TH", { minimumFractionDigits: 2 })}`;
            elNet.className = netBalance >= 0 ? "stat-value text-success" : "stat-value text-danger";
        }
        if (elTransfer) elTransfer.textContent = `฿${totalTransfers.toLocaleString("th-TH", { minimumFractionDigits: 2 })}`;
        if (elSynced) elSynced.textContent = `${syncedCount}/${allEntries.length} รายการ`;

        const badgeCount = document.getElementById("accounting-filtered-count-badge");
        if (badgeCount) badgeCount.textContent = `${allEntries.length} รายการ`;
    }

    _formatLedgerDate(raw) {
        if (!raw) return "-";
        const s = String(raw).trim();
        if (!s || s === "-") return "-";
        // Already DD/MM/YYYY
        if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)) return s;
        // ISO YYYY-MM-DD
        const isoM = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (isoM) {
            let y = parseInt(isoM[1], 10);
            if (y < 2400) y += 543;
            return `${isoM[3]}/${isoM[2]}/${y}`;
        }
        // Raw JS Date.toString() e.g. "Wed Nov 22 2569 00:00:00 GMT+0700 ..."
        const jsM = s.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2})\s+(\d{4})\b/i);
        if (jsM) {
            const mMap = { jan:"01", feb:"02", mar:"03", apr:"04", may:"05", jun:"06", jul:"07", aug:"08", sep:"09", oct:"10", nov:"11", dec:"12" };
            const mm = mMap[jsM[1].toLowerCase()] || "01";
            const dd = String(jsM[2]).padStart(2, "0");
            let y = parseInt(jsM[3], 10);
            if (y < 2400) y += 543;
            return `${dd}/${mm}/${y}`;
        }
        return s;
    }

    _formatLedgerTime(raw) {
        if (!raw) return "";
        const s = String(raw).trim();
        if (!s) return "";
        // Already HH:MM or HH:MM:SS
        const simpleM = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
        if (simpleM) return `${simpleM[1].padStart(2, "0")}:${simpleM[2]}`;
        // Raw Sheets 1899 epoch or JS Date.toString() time -> extract HH:MM
        const timeM = s.match(/\b(\d{2}):(\d{2}):\d{2}\b/);
        if (timeM) {
            if (timeM[1] === "00" && timeM[2] === "00") return "";
            return `${timeM[1]}:${timeM[2]}`;
        }
        return s.length > 12 ? "" : s;
    }

    renderHistoryTable() {
        const tbody = document.getElementById("accounting-history-tbody");
        const emptyState = document.getElementById("accounting-history-empty");
        const tableWrapper = document.getElementById("accounting-table-responsive-wrapper");
        if (!tbody) return;

        const items = this.getFilteredEntries();

        if (items.length === 0) {
            tbody.innerHTML = "";
            if (emptyState) emptyState.classList.remove("hidden");
            if (tableWrapper) tableWrapper.classList.add("hidden");
            return;
        }

        if (emptyState) emptyState.classList.add("hidden");
        if (tableWrapper) tableWrapper.classList.remove("hidden");

        let html = "";
        items.forEach((item, index) => {
            const isIncome = item.category === "รายรับ";
            const isExpense = item.category === "รายจ่าย";
            const isTransfer = item.category === "โอนเข้าบัญชี";

            let catBadgeClass = "badge-category-income";
            let amountClass = "text-income";
            let sign = "+";

            if (isExpense) {
                catBadgeClass = "badge-category-expense";
                amountClass = "text-expense";
                sign = "-";
            } else if (isTransfer) {
                catBadgeClass = "badge-category-transfer";
                amountClass = "text-transfer";
                sign = "⇄";
            }

            const amtFormatted = Number(item.totalAmount || 0).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            const hasImg = item.hasImage || !!item.imageFileUrl || (typeof item.image === "string" && item.image.length > 5);

            html += `
                <tr>
                    <td class="text-center text-muted" style="font-size: 0.75rem;">${index + 1}</td>
                    <td>
                        <div style="font-weight: 600; white-space: nowrap;">${this._formatLedgerDate(item.displayDate || item.date)}</div>
                        <small class="text-muted">${this._formatLedgerTime(item.time)}</small>
                    </td>
                    <td class="text-center">
                        <span class="badge ${catBadgeClass}">
                            ${item.category || "รายจ่าย"}
                        </span>
                    </td>
                    <td class="text-center">
                        <span class="text-xs" style="color: var(--text-muted);">
                            ${item.type === "เงินสด" ? "💵 เงินสด" : (item.type === "บัตรเครดิต" ? "💳 บัตร" : "📱 โอน")}
                        </span>
                    </td>
                    <td>
                        <div style="font-weight: 600; color: var(--text-color);">${item.title}</div>
                        <small class="text-muted" style="font-size: 0.72rem;">${item.docNumber ? ('เลขที่: ' + item.docNumber) : (item.notes || '')}</small>
                    </td>
                    <td>
                        <div style="font-size: 0.8rem; font-weight: 500;">${item.accountName || item.bankName || "-"}</div>
                        ${item.destinationAccount ? `<small style="color: #7e22ce;">➔ ${item.destinationAccount}</small>` : ''}
                    </td>
                    <td class="text-end ${amountClass}">
                        ${sign} ฿${amtFormatted}
                    </td>
                    <td class="text-center">
                        ${hasImg ? `
                            <button type="button" class="btn btn-icon-xs btn-outline-primary" onclick="window.accountingLedgerApp.viewImageModal('${item.id}')" title="ดูรูปสลิป/เอกสาร">
                                <i data-lucide="image" style="width: 14px; height: 14px;"></i>
                            </button>
                        ` : `<span class="text-muted text-xs">-</span>`}
                    </td>
                    <td class="text-center">
                        ${item.googleSynced ? `
                            <span class="badge badge-success text-xs" title="ซิงค์ลง Google Sheets สำเร็จ">
                                <i data-lucide="cloud-check" style="width: 12px; height: 12px;"></i> ซิงค์แล้ว
                            </span>
                        ` : `
                            <button type="button" class="badge badge-warning text-xs" onclick="window.accountingLedgerApp.syncSingleEntry('${item.id}')" title="คลิกเพื่อซิงค์ไปยัง Google Sheets">
                                <i data-lucide="cloud-upload" style="width: 12px; height: 12px;"></i> ยังไม่ซิงค์
                            </button>
                        `}
                    </td>
                    <td class="text-center">
                        <div class="inv-row-menu-wrapper">
                            <button type="button" class="btn-invoice-row-menu" onclick="window.accountingLedgerApp.showRowActions('${item.id}', event)">
                                <i data-lucide="more-vertical" style="width: 15px; height: 15px;"></i>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        });

        tbody.innerHTML = html;
        if (window.lucide) window.lucide.createIcons();
    }

    showRowActions(id, event) {
        if (event) {
            event.preventDefault();
            event.stopPropagation();
        }
        const entry = (window.posStore && typeof window.posStore.getAccountingEntry === "function")
            ? window.posStore.getAccountingEntry(id)
            : null;
        if (!entry) return;

        // Close any existing invoice/accounting row dropdowns
        if (window.invoiceScanner && typeof window.invoiceScanner.closeAllRowDropdowns === "function") {
            window.invoiceScanner.closeAllRowDropdowns();
        }
        const existingMenu = document.getElementById("acc-floating-row-menu");
        if (existingMenu) {
            const wasSameId = existingMenu.dataset.entryId === String(id);
            existingMenu.remove();
            if (wasSameId) return;
        }

        const btnEl = event && event.currentTarget ? event.currentTarget : (event && event.target ? event.target.closest(".btn-invoice-row-menu") : null);
        const hasImg = !!(entry.imageData || entry.imageFileUrl);

        const menuEl = document.createElement("div");
        menuEl.id = "acc-floating-row-menu";
        menuEl.className = "inv-row-dropdown-menu";
        menuEl.dataset.entryId = String(id);
        menuEl.style.position = "fixed";
        menuEl.style.zIndex = "999999";
        menuEl.style.visibility = "hidden";
        menuEl.style.left = "0px";
        menuEl.style.top = "0px";

        menuEl.innerHTML = `
            ${hasImg ? `
            <button type="button" class="inv-dropdown-item" data-act="view-img">
                <i data-lucide="image"></i> <span>ดูรูปสลิป / เอกสาร</span>
            </button>` : ""}
            <button type="button" class="inv-dropdown-item" data-act="edit">
                <i data-lucide="edit-3"></i> <span>แก้ไขรายการ</span>
            </button>
            <button type="button" class="inv-dropdown-item" data-act="sync">
                <i data-lucide="cloud-upload"></i> <span>ซิงค์ลง Google Sheets</span>
            </button>
            <div class="inv-dropdown-divider"></div>
            <button type="button" class="inv-dropdown-item text-danger" data-act="delete">
                <i data-lucide="trash-2"></i> <span>ลบรายการ</span>
            </button>
        `;

        document.body.appendChild(menuEl);
        if (window.lucide) window.lucide.createIcons();

        const btnRect = btnEl ? btnEl.getBoundingClientRect() : { left: window.innerWidth / 2, right: window.innerWidth / 2, top: window.innerHeight / 2, bottom: window.innerHeight / 2 };
        const menuWidth = Math.max(menuEl.offsetWidth || 210, 200);
        const menuHeight = menuEl.offsetHeight || 180;

        const left = Math.max(12, Math.min(window.innerWidth - menuWidth - 12, btnRect.right - menuWidth));
        menuEl.style.left = `${left}px`;

        const spaceBelow = window.innerHeight - btnRect.bottom;
        if (spaceBelow < menuHeight + 16 && btnRect.top > spaceBelow) {
            menuEl.classList.add("dropdown-open-up");
            menuEl.style.top = `${Math.max(12, btnRect.top - menuHeight - 6)}px`;
        } else {
            menuEl.style.top = `${Math.max(12, Math.min(window.innerHeight - menuHeight - 12, btnRect.bottom + 6))}px`;
        }
        menuEl.style.visibility = "visible";

        menuEl.addEventListener("click", (e) => {
            e.stopPropagation();
            const itemBtn = e.target.closest(".inv-dropdown-item");
            if (!itemBtn) return;
            const act = itemBtn.dataset.act;
            menuEl.remove();

            if (act === "view-img") {
                this.viewImageModal(id);
            } else if (act === "edit") {
                this.editEntry(entry);
            } else if (act === "sync") {
                this.syncSingleEntry(id);
            } else if (act === "delete") {
                if (confirm(`ยืนยันการลบรายการ "${entry.title}" ออกจากระบบ?`)) {
                    this.deleteEntry(id);
                }
            }
        });

        const closeHandler = (e) => {
            if (!menuEl.isConnected) {
                document.removeEventListener("click", closeHandler);
                return;
            }
            if (!menuEl.contains(e.target)) {
                menuEl.remove();
                document.removeEventListener("click", closeHandler);
            }
        };
        setTimeout(() => document.addEventListener("click", closeHandler), 0);
    }

    editEntry(entry) {
        this.editingEntryId = entry.id;
        this.userModifiedDate = true;

        const dateInput = document.getElementById("acc-field-date");
        const timeInput = document.getElementById("acc-field-time");
        const docNoInput = document.getElementById("acc-field-docnumber");
        const titleInput = document.getElementById("acc-field-title");
        const amtInput = document.getElementById("acc-field-amount");
        const notesInput = document.getElementById("acc-field-notes");

        if (dateInput && entry.rawDate) dateInput.value = entry.rawDate;
        if (timeInput) {
            const { timeStr } = this.getCurrentDateTimeStrings();
            timeInput.value = timeStr;
        }
        if (docNoInput) docNoInput.value = entry.docNumber || "";
        if (titleInput) titleInput.value = entry.title || "";
        if (amtInput) amtInput.value = entry.totalAmount || "";
        if (notesInput) notesInput.value = entry.notes || "";

        const catReverse = { "รายรับ": "income", "รายจ่าย": "expense", "โอนเข้าบัญชี": "transfer" };
        this.setCategory(catReverse[entry.category] || "expense");

        const typeReverse = { "เงินสด": "cash", "เงินโอน": "transfer", "บัตรเครดิต": "credit" };
        this.setType(typeReverse[entry.type] || "transfer");

        if (entry.imageData) {
            this.currentImageData = entry.imageData;
            this.showImagePreview(entry.imageData);
        }

        const submitBtn = document.getElementById("btn-save-accounting-entry");
        if (submitBtn) {
            submitBtn.className = "btn btn-warning btn-lg";
            submitBtn.innerHTML = `<i data-lucide="save"></i> อัปเดตรายการ & บันทึกชีต`;
        }

        const formCard = document.getElementById("panel-accounting-entry-card");
        if (formCard) formCard.scrollIntoView({ behavior: "smooth" });
        if (window.lucide) window.lucide.createIcons();
    }

    async deleteEntry(id) {
        const entryObj = (window.posStore && typeof window.posStore.getAccountingEntry === "function")
            ? window.posStore.getAccountingEntry(id)
            : null;

        if (window.posStore && typeof window.posStore.deleteAccountingEntry === "function") {
            window.posStore.deleteAccountingEntry(id);
        }

        this.renderStats();
        this.renderHistoryTable();

        const scannerInstance = window.invoiceScannerApp || window.invoiceScanner;
        if (scannerInstance) {
            if (typeof scannerInstance.renderStats === "function") scannerInstance.renderStats();
            if (typeof scannerInstance.renderHistoryTable === "function") scannerInstance.renderHistoryTable();
        }

        const syncObj = this.getGoogleSync();
        if (syncObj && typeof syncObj.deleteAccountingEntry === "function") {
            try {
                await syncObj.deleteAccountingEntry(id, entryObj);
            } catch (e) {}
        }

        if (window.showToast) {
            window.showToast("ลบรายการบัญชีและข้อมูลเอกสารที่เชื่อมโยงกันเรียบร้อยแล้ว", "info", 3000);
        }
    }

    viewImageModal(id) {
        const entry = (window.posStore && typeof window.posStore.getAccountingEntry === "function")
            ? window.posStore.getAccountingEntry(id)
            : null;
        if (!entry) return;

        const modal = document.getElementById("modal-view-accounting-image");
        const modalImg = document.getElementById("acc-modal-preview-img");
        const modalTitle = document.getElementById("acc-modal-img-title");
        const modalDriveLink = document.getElementById("acc-modal-img-drive-link");

        const rawSrc = entry.imageData || entry.imageFileUrl || (entry.image?.startsWith("http") ? entry.image : "");
        const scannerInstance = window.invoiceScannerApp || window.invoiceScanner;
        const displaySrc = (scannerInstance && typeof scannerInstance.getDisplayableImageUrl === "function")
            ? scannerInstance.getDisplayableImageUrl(rawSrc)
            : rawSrc;
        if (modalImg) modalImg.src = displaySrc || "";
        if (modalTitle) modalTitle.textContent = `สลิป/เอกสาร: ${entry.title} (${entry.category})`;
        if (modalDriveLink) {
            if (entry.imageFileUrl || (entry.image && entry.image.startsWith("http"))) {
                modalDriveLink.href = entry.imageFileUrl || entry.image;
                modalDriveLink.classList.remove("hidden");
            } else {
                modalDriveLink.classList.add("hidden");
            }
        }

        if (modal) modal.classList.remove("hidden");
        if (window.lucide) window.lucide.createIcons();
    }

    // -------------------------------------------------------------------------
    // GOOGLE SHEETS SYNC & FETCH
    // -------------------------------------------------------------------------
    async syncSingleEntry(id) {
        const entry = (window.posStore && typeof window.posStore.getAccountingEntry === "function")
            ? window.posStore.getAccountingEntry(id)
            : null;
        if (!entry) return;

        const syncObj = this.getGoogleSync();
        if (!syncObj || !syncObj.isConfigured()) {
            alert("ยังไม่ได้ตั้งค่า Google Apps Script Web App URL");
            return;
        }

        if (window.showToast) window.showToast("กำลังซิงค์ข้อมูลลง Google Sheets...", "info", 2000);

        try {
            const res = await syncObj.syncAccountingEntry(entry);
            if (res && res.status === "success") {
                entry.googleSynced = true;
                if (res.fileUrl) entry.imageFileUrl = res.fileUrl;
                window.posStore.saveAccountingEntry(entry);
                this.renderStats();
                this.renderHistoryTable();
                if (window.showToast) window.showToast("ซิงค์รายการสำเร็จแล้ว! ✅", "success", 3000);
            }
        } catch (e) {
            alert("การซิงค์ล้มเหลว: " + e.message);
        }
    }

    async syncAllUnsyncedToGoogle() {
        const allEntries = (window.posStore && typeof window.posStore.getAccountingEntries === "function")
            ? window.posStore.getAccountingEntries()
            : [];
        const unsynced = allEntries.filter(i => !i.googleSynced);

        if (unsynced.length === 0) {
            alert("ข้อมูลทุกรายการถูกซิงค์ไปยัง Google Sheets เรียบร้อยแล้ว");
            return;
        }

        const syncObj = this.getGoogleSync();
        if (!syncObj || !syncObj.isConfigured()) {
            alert("ยังไม่ได้ตั้งค่า Google Apps Script Web App URL ในระบบ กรุณาใส่ URL ในหน้าตั้งค่า");
            return;
        }

        const btn = document.getElementById("btn-sync-all-accounting-google");
        if (btn) btn.disabled = true;
        if (window.showToast) window.showToast(`กำลังส่งข้อมูล ${unsynced.length} รายการไปยัง Google Sheets...`, "info", 3000);

        try {
            const res = await syncObj.syncBatchAccountingEntries(unsynced);
            if (res && res.status === "success") {
                unsynced.forEach(item => item.googleSynced = true);
                if (window.posStore && typeof window.posStore.save === "function") {
                    window.posStore.save();
                }
                this.renderStats();
                this.renderHistoryTable();
                if (window.showToast) window.showToast(`ซิงค์ข้อมูลสำเร็จ ${unsynced.length} รายการ ✅`, "success", 4000);
            } else {
                throw new Error(res?.message || "Server returned error");
            }
        } catch (err) {
            alert("เกิดข้อผิดพลาดในการซิงค์: " + err.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    async autoFetchRemoteEntries(isManual = false) {
        const syncObj = this.getGoogleSync();
        if (!syncObj || !syncObj.isConfigured()) {
            if (isManual) alert("ยังไม่ได้ตั้งค่า Google Apps Script Web App URL ในระบบ");
            return;
        }

        const btn = document.getElementById("btn-fetch-accounting-sheets");
        if (btn) btn.disabled = true;
        if (isManual && window.showToast) window.showToast("กำลังดึงข้อมูลล่าสุดจาก Sheet 'รายการบัญชี'...", "info", 2500);

        try {
            const res = await syncObj.fetchAccountingEntries();
            if (res && res.status === "success" && Array.isArray(res.entries)) {
                let mergedCount = 0;
                const localEntries = (window.posStore && typeof window.posStore.getAccountingEntries === "function")
                    ? window.posStore.getAccountingEntries()
                    : [];

                res.entries.forEach(remote => {
                    const existingIdx = localEntries.findIndex(l => l.id === remote.id || l.uniqueId === remote.uniqueId);
                    if (existingIdx === -1) {
                        localEntries.push(remote);
                        mergedCount++;
                    } else {
                        localEntries[existingIdx].googleSynced = true;
                        if (remote.imageFileUrl) localEntries[existingIdx].imageFileUrl = remote.imageFileUrl;
                    }
                });

                if (window.posStore && typeof window.posStore.setAccountingEntries === "function") {
                    window.posStore.setAccountingEntries(localEntries);
                }

                this.renderStats();
                this.renderHistoryTable();

                if (isManual) {
                    if (window.showToast) {
                        window.showToast(`ดึงข้อมูลสำเร็จ! พบรายการใหม่ ${mergedCount} รายการ (รวม ${localEntries.length} รายการ)`, "success", 4000);
                    }
                }
            }
        } catch (err) {
            console.warn("Auto-fetch accounting entries error:", err);
            if (isManual) alert("ไม่สามารถดึงข้อมูลได้: " + err.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    async setupSheetColumns() {
        const syncObj = this.getGoogleSync();
        if (!syncObj || !syncObj.isConfigured()) {
            alert("ยังไม่ได้ตั้งค่า Google Apps Script Web App URL");
            return;
        }
        if (!confirm("ต้องการจัดระเบียบหัวคอลัมน์และสีหน้า Sheet 'รายการบัญชี' ให้เป็นมาตรฐานหรือไม่?")) return;

        try {
            if (window.showToast) window.showToast("กำลังจัดระเบียบคอลัมน์ใน Google Sheets...", "info", 2500);
            const res = await syncObj.setupAccountingSheet();
            if (res && res.status === "success") {
                alert("✅ จัดระเบียบคอลัมน์หน้า 'รายการบัญชี' สำเร็จเรียบร้อยแล้ว!");
            }
        } catch (e) {
            alert("เกิดข้อผิดพลาด: " + e.message);
        }
    }

    // -------------------------------------------------------------------------
    // EXPORT CSV & PRINT REPORT & MOBILE QR
    // -------------------------------------------------------------------------
    exportCsv() {
        const items = this.getFilteredEntries();
        if (items.length === 0) {
            alert("ไม่มีรายการสำหรับส่งออก");
            return;
        }

        const headers = ["UniqueID", "วันที่", "เวลา", "เลขที่ใบเสร็จ", "ชื่อรายการ", "ประเภทรายการ", "ชนิดรายการ", "ชื่อของบัญชี", "ธนาคาร", "เลขบัญชี", "บัญชีที่โอนเข้า", "เลขบัญชีที่โอนเข้า", "จำนวนเงินสด", "จำนวนเงินโอน", "จำนวนเงินเครดิต", "ยอดรวม", "หมายเหตุ", "Username"];
        const rows = items.map(item => [
            `"${item.uniqueId || item.id}"`,
            `"${item.displayDate || item.date || ''}"`,
            `"${item.time || ''}"`,
            `"${item.docNumber || ''}"`,
            `"${(item.title || '').replace(/"/g, '""')}"`,
            `"${item.category || ''}"`,
            `"${item.type || ''}"`,
            `"${item.accountName || ''}"`,
            `"${item.bankName || ''}"`,
            `"'${item.accountNumber || ''}"`,
            `"${item.destinationAccount || ''}"`,
            `"'${item.destinationAccountNumber || ''}"`,
            Number(item.cashAmount || 0).toFixed(2),
            Number(item.transferAmount || 0).toFixed(2),
            Number(item.creditAmount || 0).toFixed(2),
            Number(item.totalAmount || 0).toFixed(2),
            `"${(item.notes || '').replace(/"/g, '""')}"`,
            `"${item.username || ''}"`
        ]);

        const csvContent = "\uFEFF" + [headers.join(","), ...rows.map(r => r.join(","))].join("\r\n");
        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `Accounting_Ledger_${new Date().toISOString().split("T")[0]}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    printReport() {
        const items = this.getFilteredEntries();
        const win = window.open("", "_blank");
        if (!win) {
            alert("โปรดอนุญาตให้เบราว์เซอร์เปิด Pop-up เพื่อพิมพ์รายงาน");
            return;
        }

        let incomeTotal = 0;
        let expenseTotal = 0;
        let transferTotal = 0;

        items.forEach(i => {
            const a = Number(i.totalAmount || 0);
            if (i.category === "รายรับ") incomeTotal += a;
            else if (i.category === "รายจ่าย") expenseTotal += a;
            else if (i.category === "โอนเข้าบัญชี") transferTotal += a;
        });

        const rowsHtml = items.map((i, idx) => `
            <tr>
                <td style="text-align:center;">${idx + 1}</td>
                <td>${i.displayDate || i.date} ${i.time || ''}</td>
                <td><strong>${i.category}</strong> (${i.type})</td>
                <td>${i.title}</td>
                <td>${i.accountName || '-'}</td>
                <td style="text-align:right; font-weight:bold; color:${i.category === 'รายรับ' ? '#15803d' : (i.category === 'รายจ่าย' ? '#b91c1c' : '#7e22ce')}">
                    ${Number(i.totalAmount || 0).toLocaleString('th-TH', { minimumFractionDigits: 2 })}
                </td>
            </tr>
        `).join("");

        win.document.write(`
            <!DOCTYPE html>
            <html>
            <head>
                <meta charset="utf-8">
                <title>รายงานสมุดรายการบัญชี - SMART POS</title>
                <style>
                    body { font-family: 'Prompt', sans-serif, Tahoma; padding: 20px; color: #1e293b; }
                    h2 { margin: 0 0 5px 0; color: #0f172a; }
                    p { margin: 0 0 15px 0; font-size: 13px; color: #64748b; }
                    .stats-box { display: flex; gap: 20px; margin-bottom: 20px; }
                    .stat-item { padding: 10px 15px; border-radius: 8px; background: #f8fafc; border: 1px solid #e2e8f0; }
                    table { width: 100%; border-collapse: collapse; font-size: 13px; }
                    th, td { border: 1px solid #cbd5e1; padding: 8px 10px; }
                    th { background: #f1f5f9; text-align: left; }
                    @media print { button { display: none; } }
                </style>
            </head>
            <body>
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <div>
                        <h2>สมุดบันทึกรายการบัญชี (General Ledger Report)</h2>
                        <p>พิมพ์เมื่อ: ${new Date().toLocaleString('th-TH')}</p>
                    </div>
                    <button onclick="window.print()" style="padding: 8px 16px; cursor:pointer;">🖨️ สั่งพิมพ์</button>
                </div>
                <div class="stats-box">
                    <div class="stat-item"><span style="color:#15803d;">รวมรายรับ:</span> ฿${incomeTotal.toLocaleString('th-TH', {minimumFractionDigits:2})}</div>
                    <div class="stat-item"><span style="color:#b91c1c;">รวมรายจ่าย:</span> ฿${expenseTotal.toLocaleString('th-TH', {minimumFractionDigits:2})}</div>
                    <div class="stat-item"><span style="color:#0284c7;">ยอดคงเหลือสุทธิ:</span> ฿${(incomeTotal - expenseTotal).toLocaleString('th-TH', {minimumFractionDigits:2})}</div>
                    <div class="stat-item"><span style="color:#7e22ce;">ยอดโอนเข้าบัญชี:</span> ฿${transferTotal.toLocaleString('th-TH', {minimumFractionDigits:2})}</div>
                </div>
                <table>
                    <thead>
                        <tr>
                            <th style="width:40px; text-align:center;">#</th>
                            <th style="width:140px;">วัน-เวลา</th>
                            <th style="width:140px;">ประเภท/ชนิด</th>
                            <th>ชื่อรายการ</th>
                            <th style="width:150px;">บัญชี</th>
                            <th style="width:110px; text-align:right;">จำนวนเงิน (฿)</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rowsHtml}
                    </tbody>
                </table>
            </body>
            </html>
        `);
        win.document.close();
    }

    /**
     * Open Mobile WebLink Modal with dynamic QR Code & URL (Cloud Online vs Local LAN)
     */
    openMobileWebLinkModal(customHostOverride, forcedMode) {
        const modal = document.getElementById("modal-accounting-mobile-qr");
        if (!modal) return;

        if (forcedMode) {
            this.weblinkMode = forcedMode;
        } else if (!this.weblinkMode) {
            this.weblinkMode = "cloud"; // Default to Cloud Online
        }

        const syncObj = this.getGoogleSync();
        const rawGasUrl = (syncObj && typeof syncObj.getScriptUrl === "function") ? syncObj.getScriptUrl() : "";
        const geminiKey = this.getApiKey() ? encodeURIComponent(this.getApiKey()) : "";

        const savedCustomCloudUrl = localStorage.getItem("pos_custom_cloud_url");
        const cloudBaseUrl = savedCustomCloudUrl || rawGasUrl;

        // UI Tabs & Boxes
        const btnCloud = document.getElementById("btn-acc-mode-cloud-online");
        const btnLocal = document.getElementById("btn-acc-mode-local-wifi");
        const boxCloud = document.getElementById("box-acc-weblink-cloud");
        const boxLocal = document.getElementById("box-acc-weblink-local");
        const hostInfoEl = document.getElementById("acc-mobile-weblink-host-info");

        // Determine target URL based on mode
        let mobileUrl = "";

        if (this.weblinkMode === "cloud" && cloudBaseUrl) {
            // --- CLOUD ONLINE MODE (4G/5G Worldwide Access) ---
            if (btnCloud) { btnCloud.classList.add("active"); btnCloud.classList.remove("btn-ghost"); }
            if (btnLocal) { btnLocal.classList.remove("active"); btnLocal.classList.add("btn-ghost"); }
            if (boxCloud) boxCloud.classList.remove("hidden");
            if (boxLocal) boxLocal.classList.add("hidden");

            if (savedCustomCloudUrl && rawGasUrl) {
                mobileUrl = savedCustomCloudUrl + (savedCustomCloudUrl.includes("?") ? "&" : "?") + `page=accounting&gas=${encodeURIComponent(rawGasUrl)}`;
            } else {
                // Direct Google Apps Script Web App URL with page=accounting
                const separator = cloudBaseUrl.includes("?") ? "&" : "?";
                mobileUrl = `${cloudBaseUrl}${separator}page=accounting`;
            }

            if (hostInfoEl) {
                hostInfoEl.textContent = savedCustomCloudUrl 
                    ? "โหมด: คลาวด์ออนไลน์ (Custom Web Host)" 
                    : "โหมด: คลาวด์ออนไลน์ (Google Apps Script Web App)";
            }
        } else {
            // --- LOCAL WI-FI / LAN MODE ---
            this.weblinkMode = "local";
            if (btnCloud) { btnCloud.classList.remove("active"); btnCloud.classList.add("btn-ghost"); }
            if (btnLocal) { btnLocal.classList.add("active"); btnLocal.classList.remove("btn-ghost"); }
            if (boxCloud) boxCloud.classList.add("hidden");
            if (boxLocal) boxLocal.classList.remove("hidden");

            const host = window.location.hostname;
            const port = window.location.port ? `:${window.location.port}` : "";
            let targetHost = customHostOverride || host;
            const savedCustomIp = localStorage.getItem("pos_custom_host_ip");

            if (customHostOverride) {
                targetHost = customHostOverride.trim();
                localStorage.setItem("pos_custom_host_ip", targetHost);
            } else if (savedCustomIp) {
                targetHost = savedCustomIp;
            } else if (host === "localhost" || host === "127.0.0.1" || !host) {
                targetHost = "192.168.1.120";
            }

            const inputCustomIp = document.getElementById("acc-mobile-weblink-custom-ip");
            if (inputCustomIp) inputCustomIp.value = targetHost;

            // In local LAN mode, pass gas endpoint if available
            const queryParams = [];
            if (rawGasUrl) queryParams.push(`gas=${encodeURIComponent(rawGasUrl)}`);
            if (geminiKey) queryParams.push(`key=${geminiKey}`);

            mobileUrl = `${window.location.protocol === 'file:' ? 'http:' : window.location.protocol}//${targetHost}${port || ':8080'}/accounting-entry.html`;
            if (queryParams.length > 0) {
                mobileUrl += `?${queryParams.join('&')}`;
            }

            if (hostInfoEl) hostInfoEl.textContent = `โหมด: เครือข่ายในร้าน (Host: ${targetHost}${port || ':8080'})`;
        }

        const inputEl = document.getElementById("acc-mobile-weblink-input");
        const qrImgEl = document.getElementById("acc-mobile-qr-code-img");
        const openTabEl = document.getElementById("btn-acc-open-mobile-weblink-tab");

        if (inputEl) inputEl.value = mobileUrl;
        if (openTabEl) openTabEl.href = mobileUrl;

        if (qrImgEl) {
            // Generate crisp, high-contrast QR Code
            let qrRendered = false;
            if (typeof window.qrcode === "function") {
                try {
                    const qr = window.qrcode(0, 'M');
                    qr.addData(mobileUrl);
                    qr.make();
                    qrImgEl.src = qr.createDataURL(6, 4);
                    qrRendered = true;
                } catch (e) {
                    console.warn("[AccountingMobileWebLink] Local qrcode-generator failed, falling back to QR API:", e);
                }
            }
            if (!qrRendered) {
                const qrApiUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(mobileUrl)}&margin=2&ecc=M`;
                qrImgEl.src = qrApiUrl;
            }
        }

        modal.classList.remove("hidden");
        if (window.lucide) window.lucide.createIcons();
    }

    showMobileQrModal() {
        this.openMobileWebLinkModal();
    }
}

// Instantiate and attach globally
window.accountingLedgerApp = new AccountingLedgerApp();

