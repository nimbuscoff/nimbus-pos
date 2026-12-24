/* ==========================================================================
   SMART POS - MAIN APPLICATION LOGIC & CONTROLLER
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
    const store = window.posStore;

    // Toast Notification Fallback Helper (Bottom-Left Non-Blocking)
    if (!window.showToast) {
        window.showToast = function(message, type = "success", duration = 2500) {
            let container = document.getElementById("toast-container");
            if (!container) {
                container = document.createElement("div");
                container.id = "toast-container";
                container.className = "toast-container-bottom-left";
                document.body.appendChild(container);
            }
            const toast = document.createElement("div");
            toast.className = `toast-notification toast-${type}`;
            let icon = "✅";
            if (type === "warning") icon = "⚠️";
            else if (type === "error") icon = "❌";
            else if (type === "info") icon = "ℹ️";
            toast.innerHTML = `
                <span style="font-size: 1.15rem; line-height: 1; display: inline-flex; align-items: center;">${icon}</span>
                <span style="letter-spacing: 0.2px;">${message}</span>
            `;
            const fadeDelay = Math.max(0.4, (duration - 300) / 1000);
            toast.style.animation = `toastSlideUp 0.3s cubic-bezier(0.16, 1, 0.3, 1), toastFadeOut 0.3s cubic-bezier(0.16, 1, 0.3, 1) ${fadeDelay}s forwards`;
            container.appendChild(toast);
            setTimeout(() => {
                if (toast.parentNode) toast.remove();
            }, duration);
        };
    }

    // Active state tracking in app
    let activeCategory = (store.getCustomPages && store.getCustomPages()[0]) ? store.getCustomPages()[0].id : "page_1";
    let allProductsCatFilter = "cat_all";
    let activeSlotPickerTarget = null; // { pageId, slotIndex }
    let activeSlotPickerTab = "products"; // 'products' | 'categories'
    let activeCustomPageCatDrill = null; // { pageId, categoryId, categoryName }
    let isCustomPageEditMode = false;

    function setCustomPageEditMode(enabled) {
        isCustomPageEditMode = Boolean(enabled);
        const banner = document.getElementById("custom-page-edit-banner");
        const grid = document.getElementById("product-grid");
        const btnHold = document.getElementById("btn-hold-order");
        const btnCheckout = document.getElementById("btn-checkout");
        const btnExitEdit = document.getElementById("btn-exit-custom-page-edit");
        if (banner) banner.classList.toggle("hidden", !isCustomPageEditMode);
        if (grid) grid.classList.toggle("is-custom-edit-mode", isCustomPageEditMode);
        // Replace พักบิล & ชำระเงิน with เสร็จสิ้น button while in Custom Page Edit Mode!
        if (btnHold) btnHold.classList.toggle("hidden", isCustomPageEditMode);
        if (btnCheckout) btnCheckout.classList.toggle("hidden", isCustomPageEditMode);
        if (btnExitEdit) btnExitEdit.classList.toggle("hidden", !isCustomPageEditMode);
        renderProductGrid();
    }
    document.getElementById("btn-exit-custom-page-edit")?.addEventListener("click", () => {
        setCustomPageEditMode(false);
        if (window.showToast) window.showToast("บันทึกการจัดวางหน้าเมนูเรียบร้อยแล้ว", "success", 1800);
    });
    let searchQuery = "";
    let selectedPayMethod = "cash";
    let activeDiscountType = "percent";
    let activeOrder = null;

    // ----------------------------------------------------------------------
    // 1. INITIALIZATION & ICON RENDER
    // ----------------------------------------------------------------------
    let _refreshIconsRaf = 0;
    function refreshIcons() {
        if (!window.lucide) return;
        if (_refreshIconsRaf) return;
        _refreshIconsRaf = requestAnimationFrame(() => {
            _refreshIconsRaf = 0;
            if (document.querySelector("i[data-lucide]")) {
                window.lucide.createIcons();
            }
        });
    }

    function initClock() {
        const timeEl = document.getElementById("clock-time");
        const dateEl = document.getElementById("clock-date");

        function update() {
            const now = new Date();
            if (timeEl) timeEl.textContent = now.toLocaleTimeString("th-TH");
            if (dateEl) dateEl.textContent = now.toLocaleDateString("th-TH", {
                weekday: "short", day: "numeric", month: "short", year: "numeric"
            });
        }
        update();
        setInterval(update, 1000);
    }

    // Subscribe to store changes to re-render UI
    store.subscribe(() => {
        renderAllViews();
    });

    // ----------------------------------------------------------------------
    // 2. VIEW NAVIGATION & SETTINGS DROPDOWN CONTROLLER
    // ----------------------------------------------------------------------
    const navButtons = document.querySelectorAll(".nav-btn[data-target], .nav-target-btn");
    const appViews = document.querySelectorAll(".app-view");
    const settingsDropdownBtn = document.getElementById("btn-nav-settings-dropdown");
    const settingsDropdownMenu = document.getElementById("nav-settings-dropdown-menu");
    const settingsWrapper = document.getElementById("nav-settings-wrapper");

    // Toggle Dropdown Menu (Always Topmost Fixed Layer)
    if (settingsDropdownBtn && settingsDropdownMenu) {
        settingsDropdownBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const isOpen = !settingsDropdownMenu.classList.contains("hidden");
            settingsDropdownMenu.classList.toggle("hidden", isOpen);
            if (settingsWrapper) settingsWrapper.classList.toggle("open", !isOpen);

            if (!isOpen) {
                const rect = settingsDropdownBtn.getBoundingClientRect();
                settingsDropdownMenu.style.position = "fixed";
                settingsDropdownMenu.style.zIndex = "999999";
                settingsDropdownMenu.style.top = `${Math.max(8, rect.bottom + 8)}px`;
                const menuW = Math.max(settingsDropdownMenu.offsetWidth || 240, 220);
                settingsDropdownMenu.style.left = `${Math.max(12, Math.min(window.innerWidth - menuW - 12, rect.right - menuW))}px`;
                settingsDropdownMenu.style.right = "auto";
            }
        });

        // Close dropdown when clicking outside
        document.addEventListener("click", (e) => {
            if (settingsWrapper && !settingsWrapper.contains(e.target) && !settingsDropdownMenu.contains(e.target)) {
                settingsDropdownMenu.classList.add("hidden");
                settingsWrapper.classList.remove("open");
            }
        });
    }

    // Fullscreen Toggle in Settings Dropdown
    const btnToggleFullscreen = document.getElementById("btn-toggle-fullscreen");
    if (btnToggleFullscreen) {
        function isFullscreenActive() {
            return !!(document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement);
        }

        function updateFullscreenUI() {
            const isFull = isFullscreenActive();
            const textEl = document.getElementById("text-fullscreen");
            if (textEl) {
                textEl.textContent = isFull ? "ออกจากเต็มหน้าจอ" : "เต็มหน้าจอ";
            }
            btnToggleFullscreen.title = isFull ? "ออกจากโหมดเต็มหน้าจอ (Exit Fullscreen)" : "เปิดโหมดเต็มหน้าจอ (Fullscreen)";
            
            const oldIcon = btnToggleFullscreen.querySelector("i");
            if (oldIcon) {
                oldIcon.outerHTML = `<i data-lucide="${isFull ? 'minimize-2' : 'maximize-2'}" style="width: 16px; height: 16px;"></i>`;
                if (window.lucide) window.lucide.createIcons();
            }
        }

        btnToggleFullscreen.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();

            if (!isFullscreenActive()) {
                const docEl = document.documentElement;
                const req = docEl.requestFullscreen || docEl.webkitRequestFullscreen || docEl.mozRequestFullScreen || docEl.msRequestFullscreen;
                if (req) {
                    req.call(docEl).catch(err => {
                        console.warn("Fullscreen error:", err);
                        if (window.showToast) window.showToast("เบราว์เซอร์ไม่อนุญาตให้เปิดโหมดเต็มหน้าจออัตโนมัติ", "warning");
                    });
                }
            } else {
                const exit = document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen || document.msExitFullscreen;
                if (exit) {
                    exit.call(document).catch(err => {
                        console.warn("Exit fullscreen error:", err);
                    });
                }
            }

            if (settingsDropdownMenu) settingsDropdownMenu.classList.add("hidden");
            if (settingsWrapper) settingsWrapper.classList.remove("open");
        });

        ["fullscreenchange", "webkitfullscreenchange", "mozfullscreenchange", "MSFullscreenChange"].forEach(evtName => {
            document.addEventListener(evtName, updateFullscreenUI);
        });

        updateFullscreenUI();
    }

    // =========================================================================
    // 🔐 4-DIGIT PIN CODE ACCESS CONTROL (FRONT-OF-HOUSE vs FULL BACK-OFFICE)
    // =========================================================================
    const PIN_SESSION_KEY = "SMART_POS_PIN_ROLE";
    const FRONT_ALLOWED_SETTINGS_TABS = new Set([
        "panel-inventory",  // 8. จัดการสินค้า / ราคา / สต็อก
        "panel-options",    // 9. ตัวเลือกสินค้า & ท็อปปิ้ง
        "panel-receipt",    // 11. ตั้งค่าหัว/ท้ายใบเสร็จ & เครื่องพิมพ์
        "panel-members",    // 12. จัดการฐานข้อมูลสมาชิก
        "panel-history",    // ประวัติการขาย
        "panel-settlement"  // ปิดกะ / นับเงินสดส่งยอด
    ]);
    const AUTO_LOCK_IDLE_MS = 15 * 60 * 1000; // 15 minutes idle auto-lock

    let _pinBuffer = "";
    let _pinWrongCount = 0;
    let _pinLockUntil = 0;
    let _pinModalOptions = null;
    let _pinAutoLockTimer = null;

    function isBackOfficeUnlocked() {
        return sessionStorage.getItem(PIN_SESSION_KEY) === "owner";
    }

    function resetPinAutoLockTimer() {
        if (_pinAutoLockTimer) clearTimeout(_pinAutoLockTimer);
        if (!isBackOfficeUnlocked()) return;
        _pinAutoLockTimer = setTimeout(() => {
            if (isBackOfficeUnlocked()) {
                lockToFrontMode(true);
            }
        }, AUTO_LOCK_IDLE_MS);
    }

    function applyPinRoleUI() {
        const ownerUnlocked = isBackOfficeUnlocked();
        document.body.classList.toggle("mode-front-only", !ownerUnlocked);

        const pinBtn = document.getElementById("btn-pin-access-nav");
        const pinIcon = document.getElementById("pin-access-icon");
        const pinLabel = document.getElementById("pin-access-label");
        if (pinBtn) {
            pinBtn.classList.toggle("is-owner", ownerUnlocked);
            pinBtn.classList.toggle("is-front", !ownerUnlocked);
        }
        if (pinIcon) pinIcon.textContent = ownerUnlocked ? "🔓" : "🔐";
        if (pinLabel) pinLabel.textContent = "PIN";

        // Sync active user badge
        if (store && typeof store.ensureDefaultPinsMigrated === "function") {
            store.ensureDefaultPinsMigrated();
            const targetUser = ownerUnlocked
                ? store.users.find(u => u && u.role === "owner")
                : store.users.find(u => u && u.role === "cashier");
            if (targetUser) {
                store.currentUser = targetUser;
                const navName = document.getElementById("nav-user-name");
                const navAvatar = document.getElementById("nav-user-avatar");
                if (navName) navName.textContent = targetUser.username;
                if (navAvatar) navAvatar.textContent = ownerUnlocked ? "👑" : "🏪";
            }
        }

        // If locked to front-only while viewing a back-office screen, safely bounce to cashier
        if (!ownerUnlocked) {
            const activeView = document.querySelector(".app-view.view-active");
            if (activeView && (activeView.id === "view-invoices" || activeView.id === "view-accounting")) {
                switchView("view-cashier");
            } else if (activeView && activeView.id === "view-settings") {
                const activePanel = document.querySelector(".settings-panel.active");
                if (!activePanel || !FRONT_ALLOWED_SETTINGS_TABS.has(activePanel.id)) {
                    const firstAllowedBtn = document.querySelector('.settings-nav-btn[data-settings-tab="panel-inventory"]');
                    if (firstAllowedBtn) firstAllowedBtn.click();
                }
            }
        }
    }

    function lockToFrontMode(isAutoLock = false) {
        sessionStorage.setItem(PIN_SESSION_KEY, "cashier");
        if (_pinAutoLockTimer) clearTimeout(_pinAutoLockTimer);
        if (store && store.logPinAuditEvent) {
            store.logPinAuditEvent(isAutoLock ? "PIN_AUTO_LOCK" : "PIN_LOCK_FRONT", store.currentUser, isAutoLock ? "Auto-locked after idle" : "Manual lock to Front-of-House");
        }
        applyPinRoleUI();
        closePinLoginModal();
        switchView("view-cashier");
        if (typeof showToast === "function") {
            showToast(isAutoLock ? "⏱️ ล็อกกลับโหมดหน้าบ้านอัตโนมัติ (ไม่มีการใช้งาน 15 นาที)" : "🔒 ล็อกกลับสู่โหมดหน้าบ้าน (User 1) เรียบร้อย", "info");
        }
    }

    function _renderPinDots() {
        const dots = document.querySelectorAll("#pin-dots-row .pin-dot");
        dots.forEach((dot, idx) => {
            dot.classList.toggle("filled", idx < _pinBuffer.length);
        });
    }

    function _showPinError(msg, doShake = true) {
        const errEl = document.getElementById("pin-error-msg");
        if (errEl) {
            errEl.textContent = msg;
            errEl.classList.remove("hidden");
        }
        if (doShake) {
            const row = document.getElementById("pin-dots-row");
            if (row) {
                row.classList.remove("shake");
                void row.offsetWidth;
                row.classList.add("shake");
            }
        }
    }

    function _clearPinError() {
        const errEl = document.getElementById("pin-error-msg");
        if (errEl) {
            errEl.textContent = "";
            errEl.classList.add("hidden");
        }
    }

    function openPinLoginModal(options = {}) {
        _pinModalOptions = options || {};
        _pinBuffer = "";
        _renderPinDots();
        _clearPinError();

        const modal = document.getElementById("modal-pin-login");
        const titleEl = document.getElementById("pin-modal-title");
        const subEl = document.getElementById("pin-modal-subtitle");
        const modePill = document.getElementById("pin-current-mode-pill");
        const quickLockBtn = document.getElementById("btn-quick-lock-front");

        const ownerUnlocked = isBackOfficeUnlocked();
        if (titleEl) titleEl.textContent = options.title || "🔐 กรอกรหัส PIN 4 หลัก";
        if (subEl) {
            if (options.subtitle) {
                subEl.textContent = options.subtitle;
                subEl.classList.remove("hidden");
            } else {
                subEl.textContent = "";
                subEl.classList.add("hidden");
            }
        }
        if (quickLockBtn) {
            quickLockBtn.classList.toggle("hidden", !ownerUnlocked || Boolean(options.requireOwner));
        }

        if (modal) {
            modal.classList.remove("hidden");
            if (window.lucide) window.lucide.createIcons();
        }
    }

    function closePinLoginModal() {
        const modal = document.getElementById("modal-pin-login");
        if (modal) modal.classList.add("hidden");
        _pinBuffer = "";
        _pinModalOptions = null;
        _renderPinDots();
        _clearPinError();
    }

    function _submitPinBuffer() {
        const nowTs = Date.now();
        if (_pinLockUntil > nowTs) {
            const secs = Math.ceil((_pinLockUntil - nowTs) / 1000);
            _pinBuffer = "";
            _renderPinDots();
            _showPinError(`⏳ ใส่รหัสผิดหลายครั้ง กรุณารออีก ${secs} วินาที`);
            return;
        }

        const matchedUser = (store && typeof store.verifyUserPin === "function")
            ? store.verifyUserPin(_pinBuffer)
            : null;

        if (!matchedUser) {
            _pinWrongCount++;
            _pinBuffer = "";
            _renderPinDots();
            if (_pinWrongCount >= 5) {
                _pinLockUntil = Date.now() + 30000;
                _pinWrongCount = 0;
                if (store && store.logPinAuditEvent) {
                    store.logPinAuditEvent("PIN_LOCKOUT", null, "5 failed PIN attempts -> 30s cooldown");
                }
                _showPinError("⏳ ใส่รหัสผิดเกิน 5 ครั้ง ล็อกชั่วคราว 30 วินาที");
            } else {
                _showPinError(`❌ รหัส PIN ไม่ถูกต้อง (ลองได้อีก ${5 - _pinWrongCount} ครั้ง)`);
            }
            return;
        }

        const isOwnerPin = matchedUser.role === "owner" || matchedUser.role === "admin";
        if (_pinModalOptions && _pinModalOptions.requireOwner && !isOwnerPin) {
            _pinBuffer = "";
            _renderPinDots();
            _showPinError("⚠️ รหัสนี้เป็นสิทธิ์หน้าบ้าน (User 1) — กรุณาใช้ PIN เจ้าของร้าน");
            return;
        }

        // Success!
        _pinWrongCount = 0;
        _pinLockUntil = 0;
        const onSuccessCb = _pinModalOptions && typeof _pinModalOptions.onSuccess === "function" ? _pinModalOptions.onSuccess : null;
        const isOneTimeApproval = Boolean(_pinModalOptions && _pinModalOptions.oneTimeApproval);

        if (!isOneTimeApproval) {
            sessionStorage.setItem(PIN_SESSION_KEY, isOwnerPin ? "owner" : "cashier");
            if (store && store.logPinAuditEvent) {
                store.logPinAuditEvent(isOwnerPin ? "PIN_UNLOCK_OWNER" : "PIN_LOGIN_FRONT", matchedUser, isOwnerPin ? "Unlocked full back-office" : "Switched to Front-of-House");
            }
            applyPinRoleUI();
            if (isOwnerPin) {
                resetPinAutoLockTimer();
            } else {
                if (_pinAutoLockTimer) clearTimeout(_pinAutoLockTimer);
                switchView("view-cashier");
            }
        } else if (store && store.logPinAuditEvent) {
            store.logPinAuditEvent("PIN_OVERRIDE_APPROVAL", matchedUser, _pinModalOptions.subtitle || "Manager override");
        }

        closePinLoginModal();
        if (typeof showToast === "function" && !isOneTimeApproval) {
            showToast(
                isOwnerPin
                    ? `🔓 ปลดล็อกโหมดเต็มระบบ (${matchedUser.username}) — ใช้ได้ทั้งหน้าบ้านและหลังบ้าน`
                    : `🏪 เข้าสู่โหมดหน้าบ้าน (${matchedUser.username})`,
                "success"
            );
        }
        if (onSuccessCb) {
            setTimeout(() => onSuccessCb(matchedUser), 40);
        }
    }

    function _handlePinKey(key) {
        if (key === "clear") {
            _pinBuffer = "";
            _clearPinError();
            _renderPinDots();
            return;
        }
        if (key === "back") {
            _pinBuffer = _pinBuffer.slice(0, -1);
            _clearPinError();
            _renderPinDots();
            return;
        }
        if (/^\d$/.test(key) && _pinBuffer.length < 4) {
            _pinBuffer += key;
            _clearPinError();
            _renderPinDots();
            if (_pinBuffer.length === 4) {
                setTimeout(_submitPinBuffer, 90);
            }
        }
    }

    // Bind PIN Modal & Navbar Button Events
    const btnPinNav = document.getElementById("btn-pin-access-nav");
    if (btnPinNav) {
        btnPinNav.addEventListener("click", () => openPinLoginModal({}));
    }
    const btnClosePinModal = document.getElementById("btn-close-pin-modal");
    if (btnClosePinModal) {
        btnClosePinModal.addEventListener("click", closePinLoginModal);
    }
    const btnQuickLockFront = document.getElementById("btn-quick-lock-front");
    if (btnQuickLockFront) {
        btnQuickLockFront.addEventListener("click", () => lockToFrontMode(false));
    }
    const pinModalEl = document.getElementById("modal-pin-login");
    if (pinModalEl) {
        pinModalEl.addEventListener("click", (e) => {
            if (e.target === pinModalEl) closePinLoginModal();
        });
    }
    const pinNumpad = document.getElementById("pin-numpad-grid");
    if (pinNumpad) {
        pinNumpad.addEventListener("click", (e) => {
            const btn = e.target.closest(".pin-key-btn");
            if (!btn) return;
            _handlePinKey(btn.dataset.key);
        });
    }
    document.addEventListener("keydown", (e) => {
        const modal = document.getElementById("modal-pin-login");
        if (!modal || modal.classList.contains("hidden")) {
            if (isBackOfficeUnlocked()) resetPinAutoLockTimer();
            return;
        }
        if (e.key === "Escape") {
            e.preventDefault();
            closePinLoginModal();
        } else if (e.key === "Backspace") {
            e.preventDefault();
            _handlePinKey("back");
        } else if (/^\d$/.test(e.key)) {
            e.preventDefault();
            _handlePinKey(e.key);
        }
    });
    document.addEventListener("pointerdown", () => {
        if (isBackOfficeUnlocked()) resetPinAutoLockTimer();
    }, { passive: true });

    window.pinAccessController = {
        openModal: openPinLoginModal,
        closeModal: closePinLoginModal,
        lockToFront: lockToFrontMode,
        isOwnerUnlocked: isBackOfficeUnlocked,
        applyRoleUI: applyPinRoleUI,
        requestOwnerApproval: (reasonText, onApproved) => {
            if (isBackOfficeUnlocked()) {
                if (typeof onApproved === "function") onApproved(store.currentUser);
                return;
            }
            openPinLoginModal({
                title: "🔑 ขออนุมัติด้วย PIN เจ้าของร้าน",
                subtitle: reasonText || "รายการนี้ต้องได้รับการอนุมัติจากเจ้าของร้าน",
                requireOwner: true,
                oneTimeApproval: true,
                onSuccess: onApproved
            });
        }
    };

    // Switch active view with persistent state + PIN Access Guard
    function switchView(targetId) {
        if (!targetId) return;

        // Guard back-office views when in Front-of-House mode
        const backOfficeOnlyViews = new Set(["view-invoices", "view-accounting"]);
        if (!isBackOfficeUnlocked() && backOfficeOnlyViews.has(targetId)) {
            openPinLoginModal({
                title: "🔐 ปลดล็อกระบบหลังบ้าน",
                subtitle: "กรุณากรอก PIN เจ้าของร้าน (4 หลัก) เพื่อเข้าใช้งานหน้านี้",
                requireOwner: true,
                onSuccess: () => switchView(targetId)
            });
            return;
        }

        if (targetId === "view-inventory") {
            switchView("view-settings");
            const tabBtn = document.querySelector('.settings-nav-btn[data-settings-tab="panel-inventory"]');
            if (tabBtn) tabBtn.click();
            return;
        }
        if (targetId === "view-history") {
            switchView("view-settings");
            const tabBtn = document.querySelector('.settings-nav-btn[data-settings-tab="panel-history"]');
            if (tabBtn) tabBtn.click();
            return;
        }
        if (targetId === "view-settlement") {
            switchView("view-settings");
            const tabBtn = document.querySelector('.settings-nav-btn[data-settings-tab="panel-settlement"]');
            if (tabBtn) tabBtn.click();
            return;
        }

        if (!document.getElementById(targetId)) return;

        // If Front-of-House enters view-settings, default to first allowed tab (panel-inventory)
        if (targetId === "view-settings" && !isBackOfficeUnlocked()) {
            const activePanel = document.querySelector(".settings-panel.active");
            if (!activePanel || !FRONT_ALLOWED_SETTINGS_TABS.has(activePanel.id)) {
                setTimeout(() => {
                    const firstAllowedBtn = document.querySelector('.settings-nav-btn[data-settings-tab="panel-inventory"]');
                    if (firstAllowedBtn) firstAllowedBtn.click();
                }, 0);
            }
        }

        // Save active view to localStorage & URL hash so browser refresh stays on current page
        localStorage.setItem("SMART_POS_ACTIVE_VIEW", targetId);
        if (history.replaceState) {
            history.replaceState(null, "", `#${targetId}`);
        }

        navButtons.forEach(b => b.classList.remove("active"));
        appViews.forEach(v => v.classList.remove("view-active"));

        // Mark active button
        const activeBtn = document.querySelector(`.nav-target-btn[data-target="${targetId}"]`);
        if (activeBtn) activeBtn.classList.add("active");

        // Toggle Home Button visibility (Hidden on main view-cashier, Visible on other views)
        const homeBtn = document.getElementById("btn-home-nav");
        if (homeBtn) {
            if (targetId === "view-cashier") {
                homeBtn.classList.add("hidden");
            } else {
                homeBtn.classList.remove("hidden");
            }
        }

        // Toggle UI Customization button visibility (Visible ONLY on view-cashier)
        const editToggleBtn = document.getElementById("btn-toggle-edit-mode");
        if (editToggleBtn) {
            if (targetId === "view-cashier") {
                editToggleBtn.classList.remove("hidden");
            } else {
                editToggleBtn.classList.add("hidden");
                if (window.uiEditorEngine && window.uiEditorEngine.isEditMode) {
                    window.uiEditorEngine.toggleEditMode(false);
                }
            }
        }

        const targetView = document.getElementById(targetId);
        if (targetView) targetView.classList.add("view-active");

        // Close dropdown if open
        if (settingsDropdownMenu) settingsDropdownMenu.classList.add("hidden");
        if (settingsWrapper) settingsWrapper.classList.remove("open");

        // Re-render view specific data when tab opened
        if (typeof renderAllViews === "function") {
            renderAllViews();
        }

        // Auto-fetch latest invoices from Google Sheets when navigating to Invoice Scanner
        if ((targetId === "view-invoice-scanner" || targetId === "view-invoices") && window.invoiceScannerApp && typeof window.invoiceScannerApp.autoFetchRemoteInvoices === "function") {
            window.invoiceScannerApp.autoFetchRemoteInvoices(false);
        }

        // Auto-fetch / render when navigating to Accounting Ledger
        if (targetId === "view-accounting" && window.accountingLedgerApp) {
            if (typeof window.accountingLedgerApp.renderAll === "function") {
                window.accountingLedgerApp.renderAll();
            }
            if (typeof window.accountingLedgerApp.fetchRemoteEntries === "function") {
                window.accountingLedgerApp.fetchRemoteEntries(false);
            }
        }
    }
    window.switchView = switchView;

    navButtons.forEach(btn => {
        btn.addEventListener("click", () => {
            const targetId = btn.getAttribute("data-target");
            const targetTab = btn.getAttribute("data-settings-tab");
            switchView(targetId);
            if (targetTab) {
                const settingsTabBtn = document.querySelector(`.settings-nav-btn[data-settings-tab="${targetTab}"]`);
                if (settingsTabBtn) settingsTabBtn.click();
            }
        });
    });

    // Restore active view on startup
    function restoreActiveView() {
        let initialView = "view-cashier";
        const urlParams = new URLSearchParams(window.location.search);
        const urlView = urlParams.get("view");

        if (urlView === "invoices" || urlView === "view-invoices") {
            initialView = "view-invoices";
        } else if (urlView === "accounting" || urlView === "view-accounting" || urlView === "ledger") {
            initialView = "view-accounting";
        } else if (window.location.hash) {
            const hash = window.location.hash.replace("#", "");
            if (hash.startsWith("view-") && document.getElementById(hash)) {
                initialView = hash;
            } else if (hash === "invoices" || hash === "invoice" || hash === "receipts") {
                initialView = "view-invoices";
            } else if (hash === "accounting" || hash === "ledger" || hash === "view-accounting") {
                initialView = "view-accounting";
            } else if (hash.startsWith("panel-") || hash === "roster" || hash === "staff" || hash === "system" || hash === "members" || hash === "settlement" || hash === "payment") {
                initialView = "view-settings";
                setTimeout(() => {
                    const tabName = hash.startsWith("panel-") ? hash : ("panel-" + hash);
                    const tabBtn = document.querySelector(`.settings-nav-btn[data-settings-tab="${tabName}"]`);
                    if (tabBtn) tabBtn.click();
                }, 100);
            }
        } else {
            const savedView = localStorage.getItem("SMART_POS_ACTIVE_VIEW");
            if (savedView && document.getElementById(savedView)) {
                initialView = savedView;
            }
        }
        // Apply PIN Access Control on startup (fresh launch defaults safely to Front-of-House on view-cashier)
        applyPinRoleUI();
        if (!isBackOfficeUnlocked() && initialView !== "view-cashier") {
            initialView = "view-cashier";
        }
        switchView(initialView);
    }

    // Theme Toggle (Optional safeguard)
    const themeBtn = document.getElementById("theme-toggle-btn");
    if (themeBtn) {
        themeBtn.addEventListener("click", () => {
            store.theme = store.theme === "light" ? "dark" : "light";
            document.body.className = `theme-${store.theme}`;
            applyPinRoleUI();
            themeBtn.querySelector("i")?.setAttribute("data-lucide", store.theme === "light" ? "moon" : "sun");
            store.save();
            refreshIcons();
        });
    }

    // Preset Switcher
    const presetSelect = document.getElementById("preset-select");
    if (presetSelect) {
        presetSelect.value = store.currentPreset;
        presetSelect.addEventListener("change", (e) => {
            if (confirm(`คุณต้องการโหลดแม่แบบสินค้าสำหรับ "${e.target.options[e.target.selectedIndex].text}" หรือไม่? (รายการสินค้าในระบบจะถูกแทนที่ด้วยสินค้าตัวอย่างใหม่)`)) {
                store.loadPreset(e.target.value);
                activeCategory = "cat_all";
                renderAllViews();
            } else {
                presetSelect.value = store.currentPreset;
            }
        });
    }

    // Order Type Toggle (Dine-in / Takeaway)
    const orderTypeBtns = document.querySelectorAll(".btn-toggle");
    orderTypeBtns.forEach(btn => {
        btn.addEventListener("click", () => {
            orderTypeBtns.forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            store.orderType = btn.getAttribute("data-ordertype");
        });
    });

    // ----------------------------------------------------------------------
    // 3. CASHIER VIEW CONTROLLER (Custom 8x4 Blank Pages + All Menu + 🔍 Search)
    // ----------------------------------------------------------------------
    function renderCategories() {
        const container = document.getElementById("categories-container");
        if (!container) return;

        container.innerHTML = "";
        const customPages = store.getCustomPages ? store.getCustomPages() : [{ id: "page_1", name: "หน้าเปล่า 1", slots: Array(32).fill(null) }];

        // Ensure activeCategory points to a valid custom page or "cat_all"
        const validIds = new Set([...customPages.map(p => p.id), "cat_all"]);
        if (!validIds.has(activeCategory)) {
            activeCategory = customPages[0].id;
        }

        // 1. Custom Blank Pages (หน้าเปล่า 1, หน้าเปล่า 2, ... — renameable!)
        customPages.forEach(page => {
            const isActive = (activeCategory === page.id && !searchQuery);
            const chipWrap = document.createElement("div");
            chipWrap.className = `category-chip custom-page-chip ${isActive ? 'active' : ''}`;
            chipWrap.setAttribute("data-page-id", page.id);

            const nameSpan = document.createElement("span");
            nameSpan.className = "custom-page-name";
            nameSpan.textContent = page.name;
            chipWrap.appendChild(nameSpan);

            // Rename pencil icon on active custom page (or double-click any page name)
            const renameBtn = document.createElement("button");
            renameBtn.type = "button";
            renameBtn.className = "chip-inline-action";
            renameBtn.title = `เปลี่ยนชื่อ "${page.name}"`;
            renameBtn.innerHTML = `<i data-lucide="pencil" style="width:12px;height:12px;"></i>`;
            renameBtn.addEventListener("click", (ev) => {
                ev.stopPropagation();
                const newName = prompt(`ตั้งชื่อหน้าใหม่แทน "${page.name}":`, page.name);
                if (newName && newName.trim()) {
                    store.renameCustomPage(page.id, newName.trim());
                    renderCategories();
                    if (window.showToast) window.showToast(`เปลี่ยนชื่อหน้าเป็น "${newName.trim()}" เรียบร้อย`, "success", 1800);
                }
            });
            chipWrap.appendChild(renameBtn);

            // Delete button if there is more than 1 custom page
            if (customPages.length > 1) {
                const delBtn = document.createElement("button");
                delBtn.type = "button";
                delBtn.className = "chip-inline-action chip-inline-del";
                delBtn.title = `ลบหน้า "${page.name}"`;
                delBtn.innerHTML = `<i data-lucide="x" style="width:12px;height:12px;"></i>`;
                delBtn.addEventListener("click", (ev) => {
                    ev.stopPropagation();
                    if (confirm(`ต้องการลบ "${page.name}" ใช่หรือไม่?`)) {
                        store.deleteCustomPage(page.id);
                        if (activeCategory === page.id) {
                            activeCategory = store.getCustomPages()[0].id;
                        }
                        renderCategories();
                        renderProductGrid();
                    }
                });
                chipWrap.appendChild(delBtn);
            }

            chipWrap.addEventListener("click", () => {
                activeCategory = page.id;
                activeCustomPageCatDrill = null;
                if (isCustomPageEditMode) setCustomPageEditMode(false);
                document.getElementById("custom-page-cat-drill-bar")?.classList.add("hidden");
                renderCategories();
                renderProductGrid();
            });
            chipWrap.addEventListener("dblclick", (ev) => {
                ev.stopPropagation();
                const newName = prompt(`ตั้งชื่อหน้าใหม่แทน "${page.name}":`, page.name);
                if (newName && newName.trim()) {
                    store.renameCustomPage(page.id, newName.trim());
                    renderCategories();
                }
            });

            container.appendChild(chipWrap);
        });

        // 2. "+" Button to add a new custom blank page
        const addPageBtn = document.createElement("button");
        addPageBtn.type = "button";
        addPageBtn.id = "btn-add-custom-page";
        addPageBtn.className = "category-chip category-chip-add-page";
        addPageBtn.title = "เพิ่มหน้าเปล่าใหม่ (8×4 = 32 ช่อง)";
        addPageBtn.innerHTML = `<i data-lucide="plus" style="width:15px;height:15px;"></i>`;
        addPageBtn.addEventListener("click", () => {
            const created = store.addCustomPage();
            activeCategory = created.id;
            renderCategories();
            renderProductGrid();
            if (window.showToast) window.showToast(`เพิ่ม "${created.name}" (8×4 ช่อง) เรียบร้อย — กดค้างที่ช่องเพื่อเพิ่มเมนู`, "success", 2200);
        });
        container.appendChild(addPageBtn);

        // 3. "ทั้งหมด" Button to browse ALL products
        const allBtn = document.createElement("button");
        allBtn.type = "button";
        allBtn.id = "btn-view-all-products";
        allBtn.className = `category-chip category-chip-all ${(activeCategory === "cat_all" && !searchQuery) ? 'active' : ''}`;
        allBtn.textContent = "ทั้งหมด";
        allBtn.setAttribute("data-cat-id", "cat_all");
        allBtn.addEventListener("click", () => {
            activeCategory = "cat_all";
            activeCustomPageCatDrill = null;
            if (isCustomPageEditMode) setCustomPageEditMode(false);
            document.getElementById("custom-page-cat-drill-bar")?.classList.add("hidden");
            renderCategories();
            renderProductGrid();
        });
        container.appendChild(allBtn);

        // Update optional category dropdown when viewing "ทั้งหมด"
        const catFilterBar = document.getElementById("all-products-cat-filter-bar");
        const catFilterSelect = document.getElementById("all-products-cat-select");
        if (catFilterBar && catFilterSelect) {
            if (activeCategory === "cat_all" && !searchQuery) {
                catFilterBar.classList.remove("hidden");
                const prevVal = allProductsCatFilter || "cat_all";
                catFilterSelect.innerHTML = (store.categories || []).map(c =>
                    `<option value="${c.id}" ${c.id === prevVal ? 'selected' : ''}>${c.name}</option>`
                ).join("");
            } else {
                catFilterBar.classList.add("hidden");
            }
        }

        refreshIcons();
    }
    window.renderCategories = renderCategories;

    // Bind Category Filter Dropdown inside "ทั้งหมด" view
    document.getElementById("all-products-cat-select")?.addEventListener("change", (e) => {
        allProductsCatFilter = e.target.value || "cat_all";
        renderProductGrid();
    });

    // Bind Magnifying Glass Search Toggle at Far Left of Category Bar
    document.getElementById("btn-toggle-cashier-search")?.addEventListener("click", () => {
        const bar = document.getElementById("cashier-inline-search-bar");
        const inp = document.getElementById("product-search");
        if (!bar) return;
        const willOpen = bar.classList.contains("hidden");
        bar.classList.toggle("hidden");
        if (willOpen && inp) {
            inp.focus();
        } else if (!willOpen) {
            searchQuery = "";
            if (inp) inp.value = "";
            document.getElementById("clear-search-btn")?.classList.add("hidden");
            renderCategories();
            renderProductGrid();
        }
    });
    document.getElementById("btn-close-cashier-search")?.addEventListener("click", () => {
        const bar = document.getElementById("cashier-inline-search-bar");
        const inp = document.getElementById("product-search");
        if (bar) bar.classList.add("hidden");
        searchQuery = "";
        if (inp) inp.value = "";
        document.getElementById("clear-search-btn")?.classList.add("hidden");
        renderCategories();
        renderProductGrid();
    });

    // Custom 8x4 Slot Product Picker Modal Controller
    function openCustomSlotPickerModal(pageId, slotIndex) {
        activeSlotPickerTarget = { pageId, slotIndex };
        const modal = document.getElementById("modal-custom-slot-picker");
        const titleEl = document.getElementById("slot-picker-title");
        const searchEl = document.getElementById("slot-picker-search");
        const catSel = document.getElementById("slot-picker-cat-filter");
        const clearBtn = document.getElementById("btn-slot-picker-clear");
        if (!modal) return;

        const page = store.getCustomPages().find(p => p.id === pageId);
        const curSlotVal = page ? page.slots[slotIndex] : null;
        const rowNum = Math.floor(slotIndex / 8) + 1;
        const colNum = (slotIndex % 8) + 1;
        if (titleEl) titleEl.innerHTML = `<i data-lucide="grid"></i> เลือกเมนูหรือหมวดหมู่ใส่ "${page ? page.name : ''}" (แถว ${rowNum} ช่อง ${colNum})`;
        if (clearBtn) clearBtn.classList.toggle("hidden", !curSlotVal);
        if (searchEl) searchEl.value = "";
        if (catSel) {
            catSel.innerHTML = (store.categories || []).map(c => `<option value="${c.id}">${c.name}</option>`).join("");
        }

        // Auto-select tab matching existing slot content
        activeSlotPickerTab = (curSlotVal && String(curSlotVal).startsWith("catref:"))
            ? "categories"
            : ((curSlotVal && String(curSlotVal).startsWith("discref:")) ? "discounts" : "products");
        updateSlotPickerTabUI();
        renderSlotPickerProducts();
        modal.classList.remove("hidden");
        refreshIcons();
        if (searchEl) setTimeout(() => searchEl.focus(), 60);
    }

    function updateSlotPickerTabUI() {
        document.getElementById("btn-slot-tab-products")?.classList.toggle("active", activeSlotPickerTab === "products");
        document.getElementById("btn-slot-tab-categories")?.classList.toggle("active", activeSlotPickerTab === "categories");
        document.getElementById("btn-slot-tab-discounts")?.classList.toggle("active", activeSlotPickerTab === "discounts");
        const catWrap = document.getElementById("slot-picker-cat-filter-wrap");
        if (catWrap) catWrap.classList.toggle("hidden", activeSlotPickerTab !== "products");
    }

    document.getElementById("btn-slot-tab-products")?.addEventListener("click", () => {
        activeSlotPickerTab = "products";
        updateSlotPickerTabUI();
        renderSlotPickerProducts();
    });
    document.getElementById("btn-slot-tab-categories")?.addEventListener("click", () => {
        activeSlotPickerTab = "categories";
        updateSlotPickerTabUI();
        renderSlotPickerProducts();
    });
    document.getElementById("btn-slot-tab-discounts")?.addEventListener("click", () => {
        activeSlotPickerTab = "discounts";
        updateSlotPickerTabUI();
        renderSlotPickerProducts();
    });
    document.getElementById("btn-back-from-cat-drill")?.addEventListener("click", () => {
        activeCustomPageCatDrill = null;
        document.getElementById("custom-page-cat-drill-bar")?.classList.add("hidden");
        renderProductGrid();
    });

    function renderSlotPickerProducts() {
        const gridEl = document.getElementById("slot-picker-grid");
        if (!gridEl || !activeSlotPickerTarget) return;
        const q = (document.getElementById("slot-picker-search")?.value || "").trim().toLowerCase();

        // TAB 3: DISCOUNTS
        if (activeSlotPickerTab === "discounts") {
            const discs = (store.getDiscountPresets ? store.getDiscountPresets() : []).filter(d => d && d.enabled !== false && (!q || (d.name || "").toLowerCase().includes(q)));
            if (discs.length === 0) {
                gridEl.innerHTML = `<div class="text-muted text-center py-4" style="grid-column: 1 / -1;">ไม่พบรายการส่วนลด (เพิ่มได้ที่ คลังสินค้า → แท็บ 3. ส่วนลด)</div>`;
                return;
            }
            gridEl.innerHTML = discs.map(d => {
                const valStr = d.type === "percent" ? `-${d.value}%` : `-฿${Number(d.value || 0).toLocaleString()}`;
                return `
                    <button type="button" class="slot-picker-item" data-disc-ref="discref:${d.id}" style="background: #fff7ed; border-color: #fdba74;">
                        <span class="slot-picker-name">🏷️ ${d.name}</span>
                        <span class="slot-picker-price" style="color: #c2410c;">${valStr}</span>
                    </button>
                `;
            }).join("");

            gridEl.querySelectorAll(".slot-picker-item[data-disc-ref]").forEach(btn => {
                btn.addEventListener("click", () => {
                    const refVal = btn.getAttribute("data-disc-ref");
                    store.setCustomPageSlot(activeSlotPickerTarget.pageId, activeSlotPickerTarget.slotIndex, refVal);
                    document.getElementById("modal-custom-slot-picker")?.classList.add("hidden");
                    renderProductGrid();
                    if (window.showToast) window.showToast("เพิ่มปุ่มส่วนลดลงช่องเรียบร้อยแล้ว", "success", 1500);
                });
            });
            return;
        }

        // TAB 2: CATEGORIES (FOLDERS)
        if (activeSlotPickerTab === "categories") {
            const cats = (store.categories || []).filter(c => c && c.id !== "cat_all" && (!q || (c.name || "").toLowerCase().includes(q)));
            if (cats.length === 0) {
                gridEl.innerHTML = `<div class="text-muted text-center py-4" style="grid-column: 1 / -1;">ไม่พบหมวดหมู่ที่ค้นหา</div>`;
                return;
            }
            gridEl.innerHTML = cats.map(c => {
                const cnt = (store.products || []).filter(p => p.category === c.id).length;
                return `
                    <button type="button" class="slot-picker-item" data-cat-ref="catref:${c.id}" style="background: #f0f5ff; border-color: #bfd4ff;">
                        <span class="slot-picker-name">📁 ${c.name}</span>
                        <span class="slot-picker-price">${cnt} เมนู</span>
                    </button>
                `;
            }).join("");

            gridEl.querySelectorAll(".slot-picker-item[data-cat-ref]").forEach(btn => {
                btn.addEventListener("click", () => {
                    const refVal = btn.getAttribute("data-cat-ref");
                    store.setCustomPageSlot(activeSlotPickerTarget.pageId, activeSlotPickerTarget.slotIndex, refVal);
                    document.getElementById("modal-custom-slot-picker")?.classList.add("hidden");
                    renderProductGrid();
                    if (window.showToast) window.showToast("เพิ่มหมวดหมู่ลงช่องเรียบร้อยแล้ว", "success", 1500);
                });
            });
            return;
        }

        // TAB 1: INDIVIDUAL PRODUCTS
        const catId = document.getElementById("slot-picker-cat-filter")?.value || "cat_all";

        const matches = (store.products || []).filter(p => {
            const matchCat = (catId === "cat_all") || (p.category === catId);
            const matchQ = !q || (p.name && p.name.toLowerCase().includes(q)) || (p.sku && String(p.sku).toLowerCase().includes(q)) || String(p.id).toLowerCase().includes(q);
            return matchCat && matchQ;
        });

        if (matches.length === 0) {
            gridEl.innerHTML = `<div class="text-muted text-center py-4" style="grid-column: 1 / -1;">ไม่พบเมนูที่ค้นหา</div>`;
            return;
        }

        gridEl.innerHTML = matches.map(p => `
            <button type="button" class="slot-picker-item" data-prod-id="${p.id}">
                <span class="slot-picker-name">${p.name}</span>
                <span class="slot-picker-price">฿${Number(p.price || 0).toLocaleString()}</span>
            </button>
        `).join("");

        gridEl.querySelectorAll(".slot-picker-item").forEach(btn => {
            btn.addEventListener("click", () => {
                const pid = btn.getAttribute("data-prod-id");
                store.setCustomPageSlot(activeSlotPickerTarget.pageId, activeSlotPickerTarget.slotIndex, pid);
                document.getElementById("modal-custom-slot-picker")?.classList.add("hidden");
                renderProductGrid();
                if (window.showToast) window.showToast("เพิ่มเมนูลงช่องเรียบร้อยแล้ว", "success", 1500);
            });
        });
    }

    document.getElementById("slot-picker-search")?.addEventListener("input", renderSlotPickerProducts);
    document.getElementById("slot-picker-cat-filter")?.addEventListener("change", renderSlotPickerProducts);
    document.getElementById("btn-slot-picker-clear")?.addEventListener("click", () => {
        if (!activeSlotPickerTarget) return;
        store.setCustomPageSlot(activeSlotPickerTarget.pageId, activeSlotPickerTarget.slotIndex, null);
        document.getElementById("modal-custom-slot-picker")?.classList.add("hidden");
        renderProductGrid();
        if (window.showToast) window.showToast("ล้างเมนูออกจากช่องเรียบร้อยแล้ว", "info", 1500);
    });

    let _lastProductGridSig = "";
    function renderProductGrid(forceRebuild = false) {
        const grid = document.getElementById("product-grid");
        if (!grid) return;

        // Fast-skip 274-card DOM rebuild when only cart/discount/member changed (huge speedup on 4-core Android POS!)
        const customPagesList = store.getCustomPages ? store.getCustomPages() : [];
        const discList = store.getDiscountPresets ? store.getDiscountPresets() : [];
        let prodSig = String((store.products || []).length);
        for (let i = 0; i < (store.products || []).length; i++) {
            const pr = store.products[i];
            prodSig += "|" + pr.id + ":" + pr.price + ":" + pr.stock + ":" + (pr.name || "").length;
        }
        const gridSig = [
            activeCategory,
            searchQuery,
            isCustomPageEditMode ? "E1" : "E0",
            activeCustomPageCatDrill ? (activeCustomPageCatDrill.pageId + ":" + activeCustomPageCatDrill.catId) : "",
            (store.categories || []).map(c => c.id + ":" + c.name + ":" + (c.color || "") + ":" + (c.image ? 1 : 0)).join(","),
            customPagesList.map(pg => pg.id + ":" + pg.name + ":" + (pg.slots || []).join(",")).join(";"),
            discList.map(d => d.id + ":" + d.name + ":" + d.type + ":" + d.value).join(","),
            prodSig
        ].join("##");

        if (!forceRebuild && gridSig === _lastProductGridSig && grid.childElementCount > 0) {
            return;
        }
        _lastProductGridSig = gridSig;

        grid.innerHTML = "";

        const customPages = store.getCustomPages ? store.getCustomPages() : [];
        const activeCustomPage = (!searchQuery && activeCategory !== "cat_all")
            ? customPages.find(p => p.id === activeCategory)
            : null;

        // MODE A: CUSTOM BLANK PAGE — STRICTLY 8 COLUMNS × 4 ROWS = 32 SLOTS MAX (Products & Category Folders!)
        if (activeCustomPage && !(activeCustomPageCatDrill && activeCustomPageCatDrill.pageId === activeCustomPage.id)) {
            document.getElementById("custom-page-cat-drill-bar")?.classList.add("hidden");
            grid.classList.add("custom-page-8x4");
            grid.classList.toggle("is-custom-edit-mode", isCustomPageEditMode);
            const editBanner = document.getElementById("custom-page-edit-banner");
            if (editBanner) editBanner.classList.toggle("hidden", !isCustomPageEditMode);
            const prodById = new Map((store.products || []).map(p => [String(p.id), p]));
            const catById = new Map((store.categories || []).map(c => [String(c.id), c]));
            const discById = new Map((store.getDiscountPresets ? store.getDiscountPresets() : []).map(d => [String(d.id), d]));

            for (let slotIdx = 0; slotIdx < 32; slotIdx++) {
                const assignedVal = activeCustomPage.slots[slotIdx];
                const isCatRef = Boolean(assignedVal && String(assignedVal).startsWith("catref:"));
                const isDiscRef = Boolean(assignedVal && String(assignedVal).startsWith("discref:"));
                const catObj = isCatRef ? catById.get(String(assignedVal).slice(7)) : null;
                const discObj = isDiscRef ? discById.get(String(assignedVal).slice(8)) : null;
                const p = (!isCatRef && !isDiscRef && assignedVal) ? prodById.get(String(assignedVal)) : null;
                const card = document.createElement("div");
                card.setAttribute("data-slot-idx", String(slotIdx));

                if (catObj || discObj || p) {
                    const displayLabel = catObj ? catObj.name : (discObj ? discObj.name : p.name);

                    if (discObj) {
                        const valStr = discObj.type === "percent" ? `-${discObj.value}%` : `-฿${Number(discObj.value || 0).toLocaleString()}`;
                        card.className = "product-card slot-card-filled slot-card-discount";
                        card.title = isCustomPageEditMode ? `กดค้างแล้วลากเพื่อย้ายช่อง หรือคลิกเพื่อเปลี่ยน/ลบส่วนลด "${discObj.name}"` : `กดเพื่อใช้ส่วนลด "${discObj.name}" (${valStr}) กับบิลนี้`;
                        card.innerHTML = `
                            <div style="font-size: 1.15rem; line-height: 1;">🏷️</div>
                            <div class="slot-cat-name-center" style="font-size: 0.82rem; color: #9a3412;">${discObj.name}</div>
                            <span class="slot-disc-badge">${valStr}</span>
                        `;
                    } else if (catObj) {
                        const hasCatImg = Boolean(catObj.image);
                        const customBg = (catObj.color || "").trim();
                        // Compute crisp contrasting text color when a custom hex color is set
                        let textColor = "";
                        if (/^#[0-9a-f]{6}$/i.test(customBg)) {
                            const r = parseInt(customBg.slice(1, 3), 16);
                            const g = parseInt(customBg.slice(3, 5), 16);
                            const b = parseInt(customBg.slice(5, 7), 16);
                            const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
                            textColor = lum < 0.58 ? "#ffffff" : "#0f172a";
                        }
                        card.className = `product-card slot-card-filled slot-card-category ${hasCatImg ? 'has-cat-image' : 'no-cat-image'}`;
                        if (customBg) {
                            card.style.setProperty("background", customBg, "important");
                            card.style.setProperty("border-color", customBg, "important");
                            if (textColor) card.style.setProperty("color", textColor, "important");
                        }
                        card.title = isCustomPageEditMode ? `กดค้างแล้วลากเพื่อย้ายช่อง หรือคลิกเพื่อเปลี่ยน/ลบหมวดหมู่ "${catObj.name}"` : `เปิดดูเมนูในหมวดหมู่ "${catObj.name}"`;
                        if (hasCatImg) {
                            card.innerHTML = `
                                <div class="slot-cat-image-wrap"><img class="slot-cat-image" src="${catObj.image}" alt="${catObj.name}" loading="lazy"></div>
                                <div class="slot-cat-name-under" ${textColor ? `style="color:${textColor};"` : ''}>${catObj.name}</div>
                            `;
                        } else {
                            card.innerHTML = `
                                <div class="slot-cat-name-center" ${textColor ? `style="color:${textColor};"` : ''}>${catObj.name}</div>
                            `;
                        }
                    } else {
                        const lowThreshold = p.lowStockThreshold !== undefined ? Number(p.lowStockThreshold) : 5;
                        const isInactive = p.isActive === false;
                        const isUnlimited = Boolean(p.unlimitedStock) || p.trackStock === false;
                        const stockClass = isUnlimited ? '' : (p.stock <= 0 ? 'out-of-stock' : (p.stock <= lowThreshold ? 'low-stock' : ''));
                        const mediaHtml = p.image
                            ? `<div class="card-image-wrap"><img class="product-card-img" src="${p.image}" alt="${p.name}" loading="lazy"></div>`
                            : `<div class="card-image-wrap"><div class="card-image-placeholder"><i data-lucide="image"></i></div></div>`;
                        const stockBadgeText = isInactive
                            ? 'ปิดขาย'
                            : (isUnlimited ? '∞ ไม่จำกัด' : (p.stock <= 0 ? 'หมด' : `เหลือ ${p.stock}`));
                        card.className = `product-card slot-card-filled slot-card-product-full ${isInactive ? 'is-inactive' : ''} ${stockClass}`;
                        card.title = isCustomPageEditMode ? `กดค้างแล้วลากเพื่อย้ายช่อง หรือคลิกเพื่อเปลี่ยน/ลบ "${p.name}"` : `${p.name} (กดค้างเพื่อย้ายช่องหรือแก้ไขเมนู)`;
                        card.innerHTML = `
                            ${mediaHtml}
                            <div class="product-title">${p.name}</div>
                            <div class="product-meta">
                                <span class="price">฿${Number(p.price || 0).toLocaleString()}</span>
                                <span class="stock-badge">${stockBadgeText}</span>
                            </div>
                        `;
                    }

                    // Unified Pointer Handler (supports drag & drop for BOTH Product slots and Category Folder slots!)
                    let pressTimer = null;
                    let didLongPressOrDrag = false;
                    let isDragging = false;
                    let startX = 0, startY = 0;
                    let ghostEl = null;
                    let currentDropEl = null;

                    const cleanupDrag = () => {
                        if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
                        if (ghostEl) { ghostEl.remove(); ghostEl = null; }
                        if (currentDropEl) { currentDropEl.classList.remove("slot-drop-target"); currentDropEl = null; }
                        card.classList.remove("slot-dragging-source");
                        window.removeEventListener("pointermove", onPointerMove);
                        window.removeEventListener("pointerup", onPointerUp);
                        window.removeEventListener("pointercancel", onPointerCancel);
                    };

                    const beginDragVisual = (clientX, clientY) => {
                        if (isDragging) return;
                        isDragging = true;
                        didLongPressOrDrag = true;
                        const rect = card.getBoundingClientRect();
                        ghostEl = document.createElement("div");
                        ghostEl.className = "slot-drag-ghost";
                        ghostEl.style.width = `${Math.max(84, Math.round(rect.width))}px`;
                        ghostEl.style.height = `${Math.max(70, Math.round(rect.height))}px`;
                        ghostEl.style.left = `${clientX - rect.width / 2}px`;
                        ghostEl.style.top = `${clientY - rect.height / 2}px`;
                        ghostEl.innerHTML = discObj
                            ? `<div style="font-size:1rem;">🏷️</div><div class="product-title" style="font-size:0.78rem;font-weight:700;color:#9a3412;">${discObj.name}</div>`
                            : (catObj
                                ? `<div class="product-title" style="font-size:0.78rem;font-weight:700;">${catObj.name}</div>`
                                : `<div class="product-title" style="font-size:0.78rem;font-weight:700;">${p.name}</div><div class="price" style="font-size:0.8rem;font-weight:800;color:#3b5bdb;">฿${Number(p.price || 0).toLocaleString()}</div>`);
                        document.body.appendChild(ghostEl);
                        card.classList.add("slot-dragging-source");
                    };

                    const findSlotAtPoint = (x, y) => {
                        const direct = document.elementFromPoint(x, y)?.closest('#product-grid.custom-page-8x4 [data-slot-idx]');
                        if (direct) return direct;
                        const allSlots = grid.querySelectorAll('[data-slot-idx]');
                        for (const s of allSlots) {
                            const r = s.getBoundingClientRect();
                            if (x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 6 && y <= r.bottom + 6) return s;
                        }
                        return null;
                    };

                    const onPointerMove = (ev) => {
                        const dx = ev.clientX - startX;
                        const dy = ev.clientY - startY;
                        if (!isDragging && isCustomPageEditMode && Math.hypot(dx, dy) >= 8) {
                            if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
                            beginDragVisual(ev.clientX, ev.clientY);
                        }
                        if (isDragging && ghostEl) {
                            const gw = parseFloat(ghostEl.style.width) || 100;
                            const gh = parseFloat(ghostEl.style.height) || 80;
                            ghostEl.style.left = `${ev.clientX - gw / 2}px`;
                            ghostEl.style.top = `${ev.clientY - gh / 2}px`;

                            const hit = findSlotAtPoint(ev.clientX, ev.clientY);
                            if (currentDropEl && currentDropEl !== hit) {
                                currentDropEl.classList.remove("slot-drop-target");
                            }
                            currentDropEl = (hit && Number(hit.getAttribute("data-slot-idx")) !== slotIdx) ? hit : null;
                            if (currentDropEl) currentDropEl.classList.add("slot-drop-target");
                        }
                    };

                    const onPointerUp = (ev) => {
                        const dropTarget = currentDropEl || (isDragging ? findSlotAtPoint(ev.clientX, ev.clientY) : null);
                        const wasDragging = isDragging;
                        cleanupDrag();
                        isDragging = false;
                        if (wasDragging && dropTarget) {
                            const targetIdx = Number(dropTarget.getAttribute("data-slot-idx"));
                            if (!isNaN(targetIdx) && targetIdx !== slotIdx) {
                                store.swapCustomPageSlots(activeCustomPage.id, slotIdx, targetIdx);
                                renderProductGrid();
                                if (window.showToast) window.showToast(`ย้าย "${displayLabel}" ไปยังช่องใหม่เรียบร้อยแล้ว`, "success", 1400);
                            }
                        }
                    };

                    const onPointerCancel = () => {
                        cleanupDrag();
                        isDragging = false;
                    };

                    card.addEventListener("pointerdown", (ev) => {
                        if (ev.button !== 0 && ev.pointerType === "mouse") return;
                        didLongPressOrDrag = false;
                        isDragging = false;
                        startX = ev.clientX;
                        startY = ev.clientY;
                        window.addEventListener("pointermove", onPointerMove);
                        window.addEventListener("pointerup", onPointerUp);
                        window.addEventListener("pointercancel", onPointerCancel);

                        if (isCustomPageEditMode) {
                            pressTimer = setTimeout(() => {
                                beginDragVisual(startX, startY);
                            }, 180);
                        } else {
                            pressTimer = setTimeout(() => {
                                didLongPressOrDrag = true;
                                isCustomPageEditMode = true;
                                document.getElementById("custom-page-edit-banner")?.classList.remove("hidden");
                                grid.classList.add("is-custom-edit-mode");
                                document.getElementById("btn-hold-order")?.classList.add("hidden");
                                document.getElementById("btn-checkout")?.classList.add("hidden");
                                document.getElementById("btn-exit-custom-page-edit")?.classList.remove("hidden");
                                beginDragVisual(startX, startY);
                                if (window.showToast) window.showToast("เข้าสู่โหมดจัดวางเมนู — ลากไปวางช่องที่ต้องการได้เลย", "info", 2200);
                            }, 450);
                        }
                    });

                    card.addEventListener("contextmenu", (ev) => {
                        ev.preventDefault();
                        cleanupDrag();
                        if (!isCustomPageEditMode) setCustomPageEditMode(true);
                        openCustomSlotPickerModal(activeCustomPage.id, slotIdx);
                    });

                    card.addEventListener("click", () => {
                        if (didLongPressOrDrag) { didLongPressOrDrag = false; return; }
                        if (isCustomPageEditMode) {
                            openCustomSlotPickerModal(activeCustomPage.id, slotIdx);
                            return;
                        }
                        if (discObj) {
                            // Rule: % discount -> max 1 (tap same % again toggles off; tap different % replaces old %);
                            // Fixed ฿ discount -> unlimited stacking with any other % or ฿ discounts!
                            if (discObj.type === "percent") {
                                const existingPct = (store.appliedDiscounts || []).find(d => d && d.type === "percent" && Number(d.value) === Number(discObj.value));
                                if (existingPct) {
                                    store.removeAppliedDiscount(existingPct.uid);
                                    if (window.showToast) window.showToast(`ยกเลิกส่วนลด "${discObj.name}" แล้ว`, "info", 1500);
                                } else {
                                    store.setDiscount({ id: discObj.id, name: discObj.name, type: "percent", value: discObj.value });
                                    if (window.showToast) window.showToast(`🏷️ ใช้ส่วนลด "${discObj.name}" (-${discObj.value}%) (จำกัดส่วนลด % ได้ 1 รายการ)`, "success", 1800);
                                }
                            } else {
                                store.setDiscount({ id: discObj.id, name: discObj.name, type: "fixed", value: discObj.value });
                                if (window.showToast) window.showToast(`🏷️ เพิ่มส่วนลด "${discObj.name}" (-฿${Number(discObj.value || 0).toLocaleString()}) เรียบร้อย`, "success", 1600);
                            }
                            return;
                        }
                        if (catObj) {
                            // Drill down into this category's items with a Back button to return to the Custom Page!
                            activeCustomPageCatDrill = { pageId: activeCustomPage.id, categoryId: catObj.id, categoryName: catObj.name };
                            renderProductGrid();
                            return;
                        }
                        if (p.isActive === false) {
                            if (window.showToast) window.showToast(`สินค้า "${p.name}" ปิดการขายชั่วคราว`, "warning");
                            return;
                        }
                        const optionGroups = store.getOptionGroupsForProduct(p);
                        if (optionGroups && optionGroups.length > 0) {
                            openSelectProductOptionsModal(p);
                        } else {
                            store.addToCart(p.id);
                        }
                    });
                } else {
                    card.className = "product-card empty-slot-card slot-card-empty";
                    card.title = isCustomPageEditMode ? "คลิกเพื่อเพิ่มเมนูลงช่องนี้" : "กดค้างเพื่อเข้าสู่โหมดเพิ่มเมนู";
                    card.innerHTML = `
                        <div class="empty-slot-plus">+</div>
                        <div class="empty-slot-hint">เพิ่มเมนู</div>
                    `;
                    // Normal Mode: empty slot is clean/blank, ONLY long-press enters Edit Mode!
                    // Edit Mode: clicking any empty slot immediately opens Slot Product Picker!
                    let pressTimer = null;
                    let didLongPress = false;
                    card.addEventListener("pointerdown", () => {
                        if (isCustomPageEditMode) return;
                        didLongPress = false;
                        pressTimer = setTimeout(() => {
                            didLongPress = true;
                            setCustomPageEditMode(true);
                            if (window.showToast) window.showToast("เข้าสู่โหมดจัดวางเมนู (8×4 = 32 ช่อง) — คลิกช่องว่างเพื่อเพิ่มเมนูได้เลย", "info", 2400);
                        }, 450);
                    });
                    const clearT = () => { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } };
                    card.addEventListener("pointerup", clearT);
                    card.addEventListener("pointerleave", clearT);
                    card.addEventListener("pointercancel", clearT);
                    card.addEventListener("contextmenu", (ev) => {
                        ev.preventDefault();
                        clearT();
                        if (!isCustomPageEditMode) setCustomPageEditMode(true);
                        openCustomSlotPickerModal(activeCustomPage.id, slotIdx);
                    });
                    card.addEventListener("click", () => {
                        if (didLongPress) { didLongPress = false; return; }
                        if (isCustomPageEditMode) {
                            openCustomSlotPickerModal(activeCustomPage.id, slotIdx);
                        }
                    });
                }

                grid.appendChild(card);
            }
            refreshIcons();
            return;
        }

        // MODE B: CATEGORY DRILL-DOWN FROM CUSTOM PAGE, OR "ทั้งหมด", OR SEARCH MODE
        grid.classList.remove("custom-page-8x4", "is-custom-edit-mode");
        document.getElementById("custom-page-edit-banner")?.classList.add("hidden");

        const isDrillMode = Boolean(!searchQuery && activeCustomPage && activeCustomPageCatDrill && activeCustomPageCatDrill.pageId === activeCustomPage.id);
        const drillBar = document.getElementById("custom-page-cat-drill-bar");
        if (drillBar) {
            drillBar.classList.toggle("hidden", !isDrillMode);
            if (isDrillMode) {
                const backLbl = document.getElementById("lbl-back-from-cat-drill");
                const titleLbl = document.getElementById("lbl-active-cat-drill-title");
                if (backLbl) backLbl.textContent = `กลับไป "${activeCustomPage.name}"`;
                if (titleLbl) titleLbl.textContent = `📁 ${activeCustomPageCatDrill.categoryName}`;
            }
        }

        const effectiveCat = searchQuery
            ? "cat_all"
            : (isDrillMode ? activeCustomPageCatDrill.categoryId : (allProductsCatFilter || "cat_all"));
        const filtered = store.products.filter(p => {
            const matchCat = (effectiveCat === "cat_all") || (p.category === effectiveCat);
            const matchSearch = searchQuery === "" ||
                p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                (p.sku && p.sku.toLowerCase().includes(searchQuery.toLowerCase()));
            return matchCat && matchSearch;
        });

        const drillCountBadge = document.getElementById("badge-active-cat-drill-count");
        if (drillCountBadge && isDrillMode) drillCountBadge.textContent = `${filtered.length} เมนู`;
        const countBadge = document.getElementById("all-products-count-badge");
        if (countBadge) countBadge.textContent = `${filtered.length} รายการ`;

        if (filtered.length === 0) {
            grid.innerHTML = `<div class="text-muted text-center py-5 col-span-full" style="grid-column: 1 / -1;">ไม่พบรายการสินค้าที่ค้นหา</div>`;
            return;
        }

        filtered.forEach(p => {
            const lowThreshold = p.lowStockThreshold !== undefined ? Number(p.lowStockThreshold) : 5;
            const isInactive = p.isActive === false;
            const isUnlimited = Boolean(p.unlimitedStock) || p.trackStock === false;
            const stockClass = isUnlimited ? '' : (p.stock <= 0 ? 'out-of-stock' : (p.stock <= lowThreshold ? 'low-stock' : ''));
            const card = document.createElement("div");
            card.className = `product-card ${isInactive ? 'is-inactive' : ''} ${stockClass}`;
            card.setAttribute("data-ui-id", `prod_card_${p.id}`);

            const mediaHtml = p.image
                ? `<div class="card-image-wrap"><img class="product-card-img" src="${p.image}" alt="${p.name}" loading="lazy"></div>`
                : `<div class="card-image-wrap"><div class="card-image-placeholder"><i data-lucide="image"></i></div></div>`;

            const stockBadgeText = isInactive
                ? 'ปิดขาย'
                : (isUnlimited ? '∞ ไม่จำกัด' : (p.stock <= 0 ? 'หมด' : `เหลือ ${p.stock}`));

            card.innerHTML = `
                ${mediaHtml}
                <div class="product-title">${p.name}</div>
                <div class="product-meta">
                    <span class="price">฿${Number(p.price || 0).toLocaleString()}</span>
                    <span class="stock-badge">${stockBadgeText}</span>
                </div>
            `;

            card.addEventListener("click", () => {
                if (window.uiEditorEngine && window.uiEditorEngine.isEditMode) return;
                if (isInactive) {
                    if (window.showToast) window.showToast(`สินค้า "${p.name}" ปิดการขายชั่วคราว`, "warning");
                    return;
                }
                const optionGroups = store.getOptionGroupsForProduct(p);
                if (optionGroups && optionGroups.length > 0) {
                    openSelectProductOptionsModal(p);
                } else {
                    store.addToCart(p.id);
                }
            });

            grid.appendChild(card);
        });
        refreshIcons();
        return;

        // Legacy placeholder below unused
        const isEditMode = false;
        const displayProducts = filtered;
        if (isEditMode) {
            const TOTAL_GRID_SLOTS = 40;
            const emptySlotsCount = Math.max(0, TOTAL_GRID_SLOTS - displayProducts.length);

            for (let i = 0; i < emptySlotsCount; i++) {
                const slot = document.createElement("div");
                slot.className = "product-card empty-slot-card ghost-grid-slot";
                slot.setAttribute("data-ui-id", `empty_slot_${i}`);
                slot.innerHTML = `
                    <div class="card-icon text-muted" style="font-size: 1.3rem;">➕</div>
                    <div class="product-title text-muted" style="font-weight: 500; font-size: 0.78rem;">ช่องว่างสินค้า</div>
                    <div class="product-meta">
                        <span class="stock-badge" style="opacity: 0.5;">ว่าง</span>
                    </div>
                `;

                grid.appendChild(slot);
            }
        }
    }
    window.renderProductGrid = renderProductGrid;

    // ----------------------------------------------------------------------
    // LONG PRESS ON MENU GRID CONTAINER TO ENTER EDIT MODE
    // ----------------------------------------------------------------------
    const gridContainer = document.getElementById("product-grid");
    let longPressTimer = null;

    if (gridContainer) {
        function startGridLongPress(e) {
            // MUST NOT be triggered by clicking/pressing an individual product card button
            if (e.target.closest(".product-card")) {
                return;
            }

            // Already in edit mode -> ignore
            if (window.uiEditorEngine && window.uiEditorEngine.isEditMode) return;

            // Visual pressing feedback on grid container
            gridContainer.classList.add("grid-pressing");

            longPressTimer = setTimeout(() => {
                gridContainer.classList.remove("grid-pressing");
                if (window.uiEditorEngine) {
                    if (navigator.vibrate) navigator.vibrate(50);
                    window.uiEditorEngine.toggleEditMode(true);
                }
            }, 700);
        }

        function cancelGridLongPress() {
            if (longPressTimer) {
                clearTimeout(longPressTimer);
                longPressTimer = null;
            }
            gridContainer.classList.remove("grid-pressing");
        }

        gridContainer.addEventListener("mousedown", startGridLongPress);
        gridContainer.addEventListener("mouseup", cancelGridLongPress);
        gridContainer.addEventListener("mouseleave", cancelGridLongPress);

        gridContainer.addEventListener("touchstart", startGridLongPress, { passive: true });
        gridContainer.addEventListener("touchend", cancelGridLongPress);
        gridContainer.addEventListener("touchmove", cancelGridLongPress);
    }

    // Search bar event listeners
    const searchInput = document.getElementById("product-search");
    const clearSearchBtn = document.getElementById("clear-search-btn");

    if (searchInput) {
        searchInput.addEventListener("input", (e) => {
            searchQuery = e.target.value.trim();
            if (clearSearchBtn) clearSearchBtn.classList.toggle("hidden", searchQuery === "");
            renderProductGrid();
        });
    }

    if (clearSearchBtn) {
        clearSearchBtn.addEventListener("click", () => {
            searchInput.value = "";
            searchQuery = "";
            clearSearchBtn.classList.add("hidden");
            renderProductGrid();
        });
    }

    // CART RENDERER
    function renderCart() {
        const cartList = document.getElementById("cart-items-list");
        const checkoutBtn = document.getElementById("btn-checkout");
        const itemCountBadge = document.getElementById("cart-item-count");
        if (!cartList) return;

        renderCartMemberBanner();

        cartList.innerHTML = "";
        const totals = store.getCartTotals();

        if (itemCountBadge) itemCountBadge.textContent = `${totals.totalItemCount} ชิ้น`;

        const appliedDiscounts = Array.isArray(store.appliedDiscounts) ? store.appliedDiscounts : [];

        if (store.cart.length === 0 && appliedDiscounts.length === 0) {
            cartList.innerHTML = `
                <div class="text-muted text-center py-5">
                    <i data-lucide="shopping-cart" style="width: 48px; height: 48px; opacity: 0.3; margin-bottom: 0.5rem;"></i>
                    <p>ยังไม่มีสินค้าในตะกร้า</p>
                    <small>คลิกเลือกรายการสินค้าด้านซ้ายเพื่อเพิ่มลงบิล</small>
                </div>
            `;
            if (checkoutBtn) checkoutBtn.disabled = true;
        } else {
            store.cart.forEach(item => {
                const el = document.createElement("div");
                el.className = "cart-item";
                const unitPrice = store.getItemUnitPrice(item);
                const itemTotal = unitPrice * item.qty;
                const itemId = item.cartItemId || item.product.id;

                let optionsHtml = "";
                if (item.selectedOptions && item.selectedOptions.length > 0) {
                    optionsHtml = `<div class="cart-item-options-list">` +
                        item.selectedOptions.map(opt => {
                            let extraStr = '';
                            if (opt.priceExtra) {
                                const sign = opt.priceExtra > 0 ? '+' : '';
                                extraStr = ` ${sign}${opt.priceExtra}฿`;
                            }
                            return `<div class="cart-option-line">• ${opt.choiceName}${extraStr}</div>`;
                        }).join("") +
                        `</div>`;
                }

                const reqPts = Number(store.loyaltySettings.redeemPoints || 10);
                const maxRedeemVal = Number(store.loyaltySettings.redeemDiscount || 70);
                const canRedeemMember = Boolean(store.cartMember && Number(store.cartMember.points || 0) >= reqPts);
                const isThisItemRedeemed = Boolean(store.isRedeemingPoints && store.redeemedCartItemId === itemId);
                const appliedRedeemAmt = isThisItemRedeemed ? Math.min(maxRedeemVal, itemTotal) : 0;

                const memberItemRedeemHtml = canRedeemMember ? `
                    <div class="cart-item-redeem-row">
                        <button type="button" class="btn-item-redeem-pts ${isThisItemRedeemed ? 'active' : ''}" data-id="${itemId}">
                            ${isThisItemRedeemed
                                ? `✅ ใช้ ${reqPts} แต้มลดเมนูนี้แล้ว (-฿${appliedRedeemAmt.toLocaleString()}) · ยกเลิก`
                                : `🎁 ใช้ ${reqPts} แต้มลดเมนูนี้ (-฿${Math.min(maxRedeemVal, itemTotal).toLocaleString()})`}
                        </button>
                    </div>
                ` : "";

                el.innerHTML = `
                    <div class="cart-item-top-row">
                        <div class="cart-item-title-trigger" title="คลิกเพื่อแก้ไขตัวเลือกสินค้า">
                            <span class="cart-item-name">${item.product.name}</span>
                        </div>
                        <button class="btn-remove-item" data-id="${itemId}" title="ลบรายการ">
                            <i data-lucide="x-circle"></i>
                        </button>
                    </div>

                    <div class="cart-item-middle-row">
                        <div class="cart-item-options-trigger" title="คลิกเพื่อแก้ไขตัวเลือกสินค้า">
                            ${optionsHtml}
                        </div>
                        <div class="cart-item-price-large">
                            ฿${itemTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}
                        </div>
                    </div>

                    <div class="cart-item-bottom-row">
                        <div class="cart-item-unit-price">
                            ฿${unitPrice.toLocaleString(undefined, {minimumFractionDigits: 2})} x ${item.qty}
                        </div>
                        <div class="cart-item-controls">
                            <button class="qty-btn btn-minus" data-id="${itemId}">-</button>
                            <span class="cart-item-qty">${item.qty}</span>
                            <button class="qty-btn btn-plus" data-id="${itemId}">+</button>
                        </div>
                    </div>
                    ${memberItemRedeemHtml}
                `;

                el.querySelector(".btn-item-redeem-pts")?.addEventListener("click", (ev) => {
                    ev.stopPropagation();
                    store.toggleRedeemOnCartItem(itemId);
                    renderCheckoutRedeemBox();
                    updateCheckoutTotalsDisplay();
                });

                // Add click triggers to open options modal
                el.querySelectorAll(".cart-item-title-trigger, .cart-item-options-trigger").forEach(trigger => {
                    trigger.addEventListener("click", () => {
                        openSelectProductOptionsModal(item.product, item);
                    });
                });

                // Add button events
                el.querySelector(".btn-minus").addEventListener("click", (e) => {
                    e.stopPropagation();
                    store.updateCartQty(itemId, -1);
                });
                el.querySelector(".btn-plus").addEventListener("click", (e) => {
                    e.stopPropagation();
                    store.updateCartQty(itemId, 1);
                });
                el.querySelector(".btn-remove-item").addEventListener("click", (e) => {
                    e.stopPropagation();
                    store.removeFromCart(itemId);
                });

                cartList.appendChild(el);
            });

            // Render each applied discount as a full-size Cart Item card right inside #cart-items-list!
            appliedDiscounts.forEach(d => {
                if (!d) return;
                const el = document.createElement("div");
                el.className = "cart-item cart-discount-item";
                const calcAmt = d.type === "percent"
                    ? ((totals.subtotal * Number(d.value || 0)) / 100)
                    : Number(d.value || 0);
                const subLabel = d.type === "percent"
                    ? `ส่วนลดเปอร์เซ็นต์ (-${d.value}%)`
                    : `ส่วนลดจำนวนเงิน (-฿${Number(d.value || 0).toLocaleString()})`;
                el.innerHTML = `
                    <div class="cart-item-top-row">
                        <div class="cart-discount-title">
                            <span>🏷️ ${d.name || subLabel}</span>
                        </div>
                        <button type="button" class="btn-remove-discount-card" data-uid="${d.uid}" title="ยกเลิกส่วนลดนี้">
                            ✕ ยกเลิก
                        </button>
                    </div>
                    <div class="cart-item-bottom-row" style="margin-top: 6px;">
                        <div class="cart-item-unit-price" style="color: #9a3412; font-weight: 600;">
                            ${subLabel}
                        </div>
                        <div class="cart-item-price-large" style="color: #dc2626;">
                            -฿${calcAmt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                    </div>
                `;
                el.querySelector(".btn-remove-discount-card")?.addEventListener("click", (ev) => {
                    ev.stopPropagation();
                    store.removeAppliedDiscount(d.uid);
                });
                cartList.appendChild(el);
            });

            if (checkoutBtn) checkoutBtn.disabled = store.cart.length === 0;
        }

        // Summary Text Updates
        document.getElementById("summary-subtotal").textContent = `฿${totals.subtotal.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
        document.getElementById("summary-discount").textContent = `-฿${totals.discountAmount.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
        document.getElementById("summary-vat").textContent = `฿${totals.vatAmount.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
        document.getElementById("summary-grandtotal").textContent = `฿${totals.grandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
        document.getElementById("vat-rate-label").textContent = `${store.shopInfo.vatRate || 7}%`;
        document.getElementById("nav-shop-name").textContent = store.shopInfo.name || "Smart POS";

        // Hide Discount and Tax rows when amount is 0 (discounts now render as full cards inside #cart-items-list!)
        const discRow = document.getElementById("summary-discount-row");
        if (discRow) {
            discRow.style.display = totals.discountAmount > 0 ? "flex" : "none";
        }
        const discChipsEl = document.getElementById("applied-discounts-chips");
        if (discChipsEl) {
            discChipsEl.classList.add("hidden");
            discChipsEl.innerHTML = "";
        }

        const vatRow = document.getElementById("summary-vat-row");
        if (vatRow) {
            vatRow.style.display = totals.vatAmount > 0 ? "flex" : "none";
        }

        // Update Held Bills Indicator Icon next to 3-dots menu
        const activeHeldBills = store.heldBills.filter(b => b.isHeld);
        const indicatorBtn = document.getElementById("btn-held-bills-indicator");
        const heldBadge = document.getElementById("held-bills-badge");
        if (indicatorBtn && heldBadge) {
            heldBadge.textContent = activeHeldBills.length;
            indicatorBtn.classList.toggle("hidden", activeHeldBills.length === 0);
        }

        refreshIcons();
    }

    // 3-Dots Menu & Held Bills Controllers
    const cartDropdownBtn = document.getElementById("btn-cart-menu");
    const cartDropdownMenu = document.getElementById("cart-dropdown-menu");
    const cartDropdownWrapper = document.getElementById("cart-dropdown-wrapper");

    if (cartDropdownBtn && cartDropdownMenu) {
        cartDropdownBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const isOpen = !cartDropdownMenu.classList.contains("hidden");
            cartDropdownMenu.classList.toggle("hidden", isOpen);

            if (!isOpen) {
                const rect = cartDropdownBtn.getBoundingClientRect();
                cartDropdownMenu.style.position = "fixed";
                cartDropdownMenu.style.zIndex = "999999";
                cartDropdownMenu.style.top = `${Math.max(8, rect.bottom + 8)}px`;
                const menuW = Math.max(cartDropdownMenu.offsetWidth || 210, 200);
                cartDropdownMenu.style.left = `${Math.max(12, Math.min(window.innerWidth - menuW - 12, rect.right - menuW))}px`;
                cartDropdownMenu.style.right = "auto";
            }
        });

        document.addEventListener("click", (e) => {
            if (cartDropdownWrapper && !cartDropdownWrapper.contains(e.target) && !cartDropdownMenu.contains(e.target)) {
                cartDropdownMenu.classList.add("hidden");
            }
        });
    }

    // Dropdown Option 1: Print Order Slip
    document.getElementById("btn-cart-print-order")?.addEventListener("click", () => {
        if (cartDropdownMenu) cartDropdownMenu.classList.add("hidden");
        if (store.cart.length === 0) {
            alert("ไม่มีสินค้าในตะกร้าสำหรับพิมพ์ใบออเดอร์");
            return;
        }
        const totals = store.getCartTotals();
        const tempOrder = {
            id: "ORD-" + Date.now().toString().slice(-6),
            timestamp: new Date().toISOString(),
            orderType: store.orderType,
            items: store.cart.map(i => ({
                id: i.product.id,
                name: i.product.name,
                qty: i.qty,
                price: i.product.price,
                total: i.product.price * i.qty
            })),
            totals: totals,
            payment: { method: "-", tendered: totals.grandTotal, change: 0 },
            shopSnapshot: { ...store.shopInfo }
        };
        openReceiptModal(tempOrder, "order");
    });

    // Dropdown Option 2: Print Invoice
    document.getElementById("btn-cart-print-invoice")?.addEventListener("click", () => {
        if (cartDropdownMenu) cartDropdownMenu.classList.add("hidden");
        if (store.cart.length === 0) {
            alert("ไม่มีสินค้าในตะกร้าสำหรับพิมพ์ใบแจ้งหนี้");
            return;
        }
        const totals = store.getCartTotals();
        const tempOrder = {
            id: "INV-" + Date.now().toString().slice(-6),
            timestamp: new Date().toISOString(),
            orderType: store.orderType,
            items: store.cart.map(i => ({
                id: i.product.id,
                name: i.product.name,
                qty: i.qty,
                price: i.product.price,
                total: i.product.price * i.qty
            })),
            totals: totals,
            payment: { method: "-", tendered: totals.grandTotal, change: 0 },
            shopSnapshot: { ...store.shopInfo }
        };
        openReceiptModal(tempOrder, "invoice");
    });

    // Dropdown Option 3: Print Stickers (2x3 cm)
    document.getElementById("btn-cart-print-sticker")?.addEventListener("click", () => {
        if (cartDropdownMenu) cartDropdownMenu.classList.add("hidden");
        if (store.cart.length === 0) {
            alert("ไม่มีสินค้าในตะกร้าสำหรับพิมพ์สติกเกอร์");
            return;
        }
        const tempOrder = {
            id: "STK-" + Date.now().toString().slice(-4),
            timestamp: new Date().toISOString(),
            orderType: store.orderType,
            items: store.cart.map(i => ({
                id: i.product.id,
                name: i.product.name,
                qty: i.qty,
                price: i.product.price,
                total: i.product.price * i.qty,
                selectedOptions: i.selectedOptions || []
            }))
        };
        printOrderStickers(tempOrder);
    });

    // Dropdown Option 4: Cancel Order
    document.getElementById("btn-cart-cancel-order")?.addEventListener("click", () => {
        if (cartDropdownMenu) cartDropdownMenu.classList.add("hidden");
        if (store.cart.length > 0 && confirm("คุณต้องการยกเลิกออเดอร์และล้างสินค้าในตะกร้าทั้งหมดใช่หรือไม่?")) {
            store.clearCart();
        }
    });

    // ----------------------------------------------------------------------
    // HELD BILLS 5x5 GRID & DETAIL CONTROLLER
    // ----------------------------------------------------------------------
    const heldBillsGrid = document.getElementById("held-bills-grid");
    const heldDetailModal = document.getElementById("modal-held-detail");
    
    let isHeldSettingsMode = false;
    let activeDetailSlotId = null;
    let draggedSlotIndex = null;

    // Helper: Switch Left Subpanel (Product Catalogue vs Held Bills)
    function switchCataloguePanel(panelName) {
        const productPanel = document.getElementById("panel-product-catalogue");
        const heldPanel = document.getElementById("panel-held-bills");

        if (panelName === "held") {
            if (productPanel) productPanel.classList.add("hidden");
            if (heldPanel) heldPanel.classList.remove("hidden");
            renderHeldBillsModal();
        } else {
            if (heldPanel) heldPanel.classList.add("hidden");
            if (productPanel) productPanel.classList.remove("hidden");
        }
        refreshIcons();
    }

    // Helper: Format Elapsed Time from ISO Timestamp to Live Digital String
    function formatElapsedTime(isoTimestamp) {
        if (!isoTimestamp) return "00:00:00";
        const start = new Date(isoTimestamp).getTime();
        const now = Date.now();
        const diffSeconds = Math.max(0, Math.floor((now - start) / 1000));
        
        const hrs = Math.floor(diffSeconds / 3600);
        const mins = Math.floor((diffSeconds % 3600) / 60);
        const secs = diffSeconds % 60;

        if (hrs > 0) {
            return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
        }
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }

    // Live Timer Interval (only queries DOM when Held Bills panel or Detail Modal is actually visible!)
    setInterval(() => {
        const heldPanel = document.getElementById("panel-held-bills");
        const isHeldPanelVisible = heldPanel && !heldPanel.classList.contains("hidden");
        if (isHeldPanelVisible) {
            document.querySelectorAll(".held-elapsed-timer[data-timestamp]").forEach(el => {
                const ts = el.getAttribute("data-timestamp");
                el.textContent = `⏱️ ${formatElapsedTime(ts)}`;
            });
        }
        
        // Update Detail Modal timer if open
        if (activeDetailSlotId && heldDetailModal && !heldDetailModal.classList.contains("hidden")) {
            const slot = store.heldBills.find(s => s.id === activeDetailSlotId);
            if (slot && slot.isHeld) {
                const durationEl = document.getElementById("held-detail-duration");
                if (durationEl) durationEl.textContent = `⏱️ ${formatElapsedTime(slot.timestamp)}`;
            }
        }
    }, 1000);

    function renderHeldBillsModal() {
        if (!heldBillsGrid) return;
        heldBillsGrid.innerHTML = "";

        // Toggle Settings Banner
        const settingsBanner = document.getElementById("held-settings-banner");
        const normalSubtitle = document.getElementById("held-normal-subtitle");
        const settingsBtn = document.getElementById("btn-held-settings");

        if (settingsBanner) settingsBanner.classList.toggle("hidden", !isHeldSettingsMode);
        if (normalSubtitle) normalSubtitle.classList.toggle("hidden", isHeldSettingsMode);
        if (settingsBtn) settingsBtn.classList.toggle("active", isHeldSettingsMode);

        store.heldBills.forEach((slot, index) => {
            const card = document.createElement("div");
            card.className = `held-card ${slot.isHeld ? 'held-card-active' : 'held-card-empty'} ${isHeldSettingsMode ? 'is-settings-mode' : ''}`;
            card.setAttribute("data-id", slot.id);
            card.setAttribute("data-index", index);

            if (isHeldSettingsMode) {
                card.setAttribute("draggable", "true");
            }

            const totalItems = slot.cart ? slot.cart.reduce((sum, item) => sum + item.qty, 0) : 0;
            const grandTotal = slot.totals ? slot.totals.grandTotal : 0;
            const startTimeStr = slot.timestamp ? new Date(slot.timestamp).toLocaleTimeString("th-TH", {hour:'2-digit', minute:'2-digit'}) : "";

            card.innerHTML = `
                <div class="held-card-header">
                    <div style="display: flex; align-items: center; gap: 0.3rem; min-width: 0;">
                        ${isHeldSettingsMode ? `<span class="drag-handle" title="กดค้างลากเพื่อสลับตำแหน่ง"><i data-lucide="grip-vertical" style="width:14px;height:14px;"></i></span>` : ''}
                        <div class="held-card-title" title="${slot.name}">${slot.name}</div>
                    </div>
                    <span class="held-card-badge">${slot.isHeld ? 'บันทึกแล้ว' : 'ว่าง'}</span>
                </div>

                <div class="held-card-body">
                    ${slot.isHeld ? `
                        <div class="held-card-items-info">${totalItems} รายการ</div>
                        <div class="held-card-price">฿${grandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}</div>
                        <div class="held-card-time">บันทึก: ${startTimeStr} น.</div>
                        <div class="held-elapsed-timer" data-timestamp="${slot.timestamp}">
                            ⏱️ ${formatElapsedTime(slot.timestamp)}
                        </div>
                    ` : `
                        <div class="text-muted text-center py-2">
                            ${store.cart.length > 0 ? '<small style="color:var(--primary); font-weight:600;">+ กดพักลงช่องนี้</small>' : '<small>ช่องว่าง</small>'}
                        </div>
                    `}
                </div>

                ${isHeldSettingsMode ? `
                    <div style="display: flex; gap: 0.25rem; justify-content: flex-end; margin-top: 0.4rem; padding-top: 0.4rem; border-top: 1px dashed var(--border-color);">
                        <button class="btn btn-secondary btn-sm btn-edit-slot" data-id="${slot.id}" title="แก้ไขชื่อหัวบิล"><i data-lucide="edit-2" style="width:12px;height:12px;"></i></button>
                        <button class="btn btn-danger btn-sm btn-del-slot" data-id="${slot.id}" ${slot.isHeld ? 'disabled' : ''} title="ลบช่องบิล"><i data-lucide="trash" style="width:12px;height:12px;"></i></button>
                    </div>
                ` : ''}
            `;

            // Drag and Drop Events for Settings Mode
            if (isHeldSettingsMode) {
                card.addEventListener("dragstart", (e) => {
                    draggedSlotIndex = index;
                    card.classList.add("is-dragging");
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", index);
                });

                card.addEventListener("dragend", () => {
                    card.classList.remove("is-dragging");
                    draggedSlotIndex = null;
                });

                card.addEventListener("dragover", (e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                });

                card.addEventListener("drop", (e) => {
                    e.preventDefault();
                    if (draggedSlotIndex !== null && draggedSlotIndex !== index) {
                        store.reorderHeldSlots(draggedSlotIndex, index);
                        renderHeldBillsModal();
                    }
                });

                // Edit Name in Settings Mode
                card.querySelector(".btn-edit-slot")?.addEventListener("click", (e) => {
                    e.stopPropagation();
                    const newName = prompt(`แก้ไขชื่อหัวบิล (${slot.name}):`, slot.name);
                    if (newName !== null) {
                        store.updateSlotName(slot.id, newName);
                        renderHeldBillsModal();
                    }
                });

                // Delete Empty Slot in Settings Mode
                card.querySelector(".btn-del-slot")?.addEventListener("click", (e) => {
                    e.stopPropagation();
                    if (confirm(`คุณต้องการลบช่องบิล "${slot.name}" ใช่หรือไม่?`)) {
                        store.deleteHeldSlot(slot.id);
                        renderHeldBillsModal();
                    }
                });
            } else {
                // Normal Mode Click on Card
                card.addEventListener("click", () => {
                    if (slot.isHeld) {
                        // Open Detail View Modal
                        openHeldDetailModal(slot);
                    } else {
                        // Empty slot click: if cart has items, hold cart to this slot!
                        if (store.cart.length > 0) {
                            store.holdCartToSlot(slot.id);
                            switchCataloguePanel("catalogue"); // Return to product catalogue!
                        } else {
                            alert(`ช่อง "${slot.name}" เป็นช่องว่าง กรุณาเลือกสินค้าลงตะกร้าก่อนทำการกดพักบิล`);
                        }
                    }
                });
            }

            heldBillsGrid.appendChild(card);
        });

        refreshIcons();
    }

    // Open Held Detail Modal
    function openHeldDetailModal(slot) {
        if (!slot) return;
        activeDetailSlotId = slot.id;

        const titleEl = document.getElementById("held-detail-title");
        const timeEl = document.getElementById("held-detail-time");
        const durationEl = document.getElementById("held-detail-duration");
        const itemsContainer = document.getElementById("held-detail-items-list");
        const totalAmountEl = document.getElementById("held-detail-total-amount");

        if (titleEl) titleEl.textContent = slot.name;
        if (timeEl) timeEl.textContent = slot.timestamp ? new Date(slot.timestamp).toLocaleString("th-TH") : "-";
        if (durationEl) durationEl.textContent = `⏱️ ${formatElapsedTime(slot.timestamp)}`;

        if (itemsContainer) {
            itemsContainer.innerHTML = "";
            (slot.cart || []).forEach(item => {
                const row = document.createElement("div");
                row.className = "held-detail-item-row";
                row.innerHTML = `
                    <div>
                        <strong>${item.product.name}</strong>
                        <div class="text-muted text-xs">฿${item.product.price.toLocaleString()} x ${item.qty}</div>
                    </div>
                    <strong>฿${(item.product.price * item.qty).toLocaleString()}</strong>
                `;
                itemsContainer.appendChild(row);
            });
        }

        const grandTotal = slot.totals ? slot.totals.grandTotal : 0;
        if (totalAmountEl) totalAmountEl.textContent = `฿${grandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}`;

        heldDetailModal.classList.remove("hidden");
    }

    // Delete Held Bill Button inside Detail Modal (Corner Trash Button)
    document.getElementById("btn-delete-held-bill")?.addEventListener("click", () => {
        if (!activeDetailSlotId) return;
        const slot = store.heldBills.find(s => s.id === activeDetailSlotId);
        const name = slot ? slot.name : "";

        if (confirm("คุณต้องการลบบันทึกนี้หรือไม่?")) {
            store.clearHeldSlot(activeDetailSlotId);
            heldDetailModal.classList.add("hidden");
            activeDetailSlotId = null;
            renderCart(); // Refresh indicator badge & cart
            renderHeldBillsModal(); // Refresh held panel grid
            alert("ลบบันทึกพักบิลเรียบร้อยแล้ว");
        }
    });

    // Resume Bill Button inside Detail Modal
    document.getElementById("btn-resume-from-detail")?.addEventListener("click", () => {
        if (!activeDetailSlotId) return;

        if (store.cart.length > 0 && !confirm("มีสินค้าในตะกร้าปัจจุบัน ต้องการดึงบิลนี้มาแทนที่หรือไม่?")) {
            return;
        }

        store.resumeHeldBill(activeDetailSlotId);
        heldDetailModal.classList.add("hidden");
        activeDetailSlotId = null;
        switchCataloguePanel("catalogue"); // Return to product catalogue!
    });

    // Header Action Buttons in Held Bills Panel
    document.getElementById("btn-hold-order")?.addEventListener("click", () => {
        switchCataloguePanel("held");
    });

    document.getElementById("btn-held-bills-indicator")?.addEventListener("click", () => {
        switchCataloguePanel("held");
    });

    document.getElementById("btn-back-to-catalogue")?.addEventListener("click", () => {
        switchCataloguePanel("catalogue");
    });

    document.getElementById("btn-add-held-slot")?.addEventListener("click", () => {
        const name = prompt("กรอกชื่อหัวบิลใหม่ (เช่น Meeting Room หรือ โต๊ะ VIP 1):");
        if (name !== null) {
            store.addHeldSlot(name);
            renderHeldBillsModal();
        }
    });

    document.getElementById("btn-held-settings")?.addEventListener("click", () => {
        isHeldSettingsMode = !isHeldSettingsMode;
        renderHeldBillsModal();
    });

    document.getElementById("btn-close-held-settings")?.addEventListener("click", () => {
        isHeldSettingsMode = false;
        renderHeldBillsModal();
    });

    // VAT Toggle
    document.getElementById("vat-toggle")?.addEventListener("change", (e) => {
        store.isVatEnabled = e.target.checked;
        renderCart();
    });

    // Discount Modal Controls
    const discountModal = document.getElementById("modal-discount");
    document.getElementById("btn-discount-modal")?.addEventListener("click", () => {
        discountModal.classList.remove("hidden");
    });

    const discTypeBtns = document.querySelectorAll(".disc-type-btn");
    discTypeBtns.forEach(btn => {
        btn.addEventListener("click", () => {
            discTypeBtns.forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            activeDiscountType = btn.getAttribute("data-type");
        });
    });

    document.getElementById("btn-apply-discount")?.addEventListener("click", () => {
        const valInput = document.getElementById("discount-value-input");
        const val = parseFloat(valInput.value) || 0;
        if (val > 0) {
            store.setDiscount({ type: activeDiscountType, value: val });
        }
        discountModal.classList.add("hidden");
        renderCart();
    });

    document.getElementById("btn-remove-discount")?.addEventListener("click", () => {
        store.clearAllDiscounts();
        document.getElementById("discount-value-input").value = "";
        discountModal.classList.add("hidden");
        renderCart();
    });

    // ----------------------------------------------------------------------
    // 4. CHECKOUT & PAYMENT CONTROLLER
    // ----------------------------------------------------------------------
    const checkoutModal = document.getElementById("modal-checkout");
    const checkoutBtn = document.getElementById("btn-checkout");
    const cashInput = document.getElementById("cash-tendered-input");
    const confirmPaymentBtn = document.getElementById("btn-confirm-payment");
    let isCashInputNew = true;

    if (checkoutBtn) {
        checkoutBtn.addEventListener("click", () => {
            renderCheckoutRedeemBox();
            const totals = store.getCartTotals();
            document.getElementById("pay-total-display").textContent = `฿${totals.grandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
            document.getElementById("pp-amount-display").textContent = `฿${totals.grandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
            document.getElementById("card-amount-display").textContent = `฿${totals.grandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
            const ppName = store.shopInfo.promptPayName || store.shopInfo.name || "";
            const ppNameEl = document.getElementById("pp-account-name");
            if (ppNameEl) {
                ppNameEl.textContent = ppName ? `ชื่อบัญชี: ${ppName}` : "";
                ppNameEl.style.display = ppName ? "block" : "none";
            }
            document.getElementById("pp-account-number").textContent = `พร้อมเพย์: ${store.shopInfo.promptPay || '0812345678'}`;

            // Render Payment Method Buttons & Smart Denominations
            renderPaymentMethodTabs();
            updateSmartDenomButtons(totals.grandTotal);

            // Reset Cash Input to exact amount
            cashInput.value = totals.grandTotal;
            isCashInputNew = true;
            updateCashChangeDisplay();

            // Open Modal
            checkoutModal.classList.remove("hidden");
            switchPaymentMethod("cash");
        });
    }

    // Dynamic Payment Method Tabs Renderer
    function isDeliveryPaymentMethodObj(m) {
        if (!m) return false;
        if (m.isDeliveryAgency !== undefined) return Boolean(m.isDeliveryAgency);
        return /grab|lineman|line\s*man|shopee\s*food|robinhood|foodpanda|delivery/i.test(String(m.name || ""));
    }

    function renderPaymentMethodTabs() {
        const tabsContainer = document.getElementById("payment-methods-tabs");
        if (!tabsContainer) return;

        tabsContainer.innerHTML = "";
        const methods = store.shopInfo.paymentMethods || [
            { id: "cash", name: "เงินสด (Cash)", icon: "banknote", enabled: true },
            { id: "promptpay", name: "สแกน PromptPay", icon: "qr-code", enabled: true },
            { id: "card", name: "บัตรเครดิต / EDC", icon: "credit-card", enabled: true }
        ];

        const activeMethods = methods.filter(m => m.enabled !== false);
        if (activeMethods.length === 0) {
            activeMethods.push({ id: "cash", name: "เงินสด (Cash)", icon: "banknote", enabled: true });
        }

        activeMethods.forEach((m) => {
            const isDeliv = isDeliveryPaymentMethodObj(m);
            const btn = document.createElement("button");
            btn.className = `pay-method-btn ${m.id === selectedPayMethod ? "active" : ""}`;
            btn.setAttribute("data-method", m.id);
            btn.innerHTML = `<i data-lucide="${isDeliv ? 'bike' : (m.icon || 'wallet')}"></i> ${m.name}`;
            btn.addEventListener("click", () => {
                switchPaymentMethod(m.id, m.name);
            });
            tabsContainer.appendChild(btn);
        });

        if (window.lucide) lucide.createIcons();
    }

    // Payment Method Switcher
    function switchPaymentMethod(methodId, methodName = "") {
        selectedPayMethod = methodId;

        // Toggle tab buttons active state
        const tabBtns = document.querySelectorAll("#payment-methods-tabs .pay-method-btn");
        tabBtns.forEach(b => {
            b.classList.toggle("active", b.getAttribute("data-method") === methodId);
        });

        // Hide all pay panels
        const payPanels = document.querySelectorAll(".pay-panel");
        payPanels.forEach(p => p.classList.remove("active"));

        const targetPanel = document.getElementById(`pay-panel-${methodId}`);
        if (targetPanel) {
            targetPanel.classList.add("active");
        } else {
            // Fallback for custom & Delivery Agency payment methods
            const customPanel = document.getElementById("pay-panel-custom");
            if (customPanel) {
                customPanel.classList.add("active");
                const methodObj = (store.shopInfo.paymentMethods || []).find(pm => pm.id === methodId);
                const resolvedName = methodName || (methodObj ? methodObj.name : "ชำระเงิน");
                const isDeliv = isDeliveryPaymentMethodObj(methodObj);

                const title = document.getElementById("custom-pay-title");
                if (title) title.textContent = isDeliv ? `🛵 ${resolvedName} (Delivery)` : resolvedName;
                const totals = store.getCartTotals();
                const amountDisp = document.getElementById("custom-amount-display");
                if (amountDisp) amountDisp.textContent = `฿${totals.grandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}`;

                const delivBox = document.getElementById("checkout-delivery-order-box");
                const delivInput = document.getElementById("checkout-delivery-order-no");
                if (delivBox) {
                    delivBox.classList.toggle("hidden", !isDeliv);
                }
                if (delivInput) {
                    delivInput.value = "";
                    if (isDeliv) {
                        setTimeout(() => delivInput.focus(), 60);
                    }
                }
            }
        }

        if (methodId === "promptpay") {
            generatePromptPayQR();
            confirmPaymentBtn.disabled = false;
        } else if (methodId === "cash") {
            updateCashChangeDisplay();
        } else {
            confirmPaymentBtn.disabled = false;
        }
    }

    // Smart Denomination Buttons (เงินทอนตรงตัว & ธนบัตรไทย)
    function updateSmartDenomButtons(grandTotal) {
        const denomGrid = document.getElementById("denom-grid");
        if (!denomGrid) return;
        denomGrid.innerHTML = "";

        const smartValues = getSmartDenominations(grandTotal);
        smartValues.forEach(val => {
            const btn = document.createElement("button");
            btn.className = "btn-denom";
            btn.setAttribute("data-amount", val);
            btn.textContent = `฿${val.toLocaleString(undefined, {maximumFractionDigits: 2})}`;

            btn.addEventListener("click", () => {
                if (cashInput) {
                    cashInput.value = val;
                    isCashInputNew = true;
                    updateCashChangeDisplay();
                }
            });
            denomGrid.appendChild(btn);
        });
    }

    function getSmartDenominations(total) {
        const amount = parseFloat(total) || 0;
        if (amount <= 0) return [20, 50, 100, 500, 1000];

        const values = new Set();

        // 1. Smart change amounts (เงินทอนตรงตัว > amount)
        const next50 = Math.ceil(amount / 50) * 50;
        if (next50 > amount) values.add(next50);

        const next100 = Math.ceil(amount / 100) * 100;
        if (next100 > amount) values.add(next100);

        const next500 = Math.ceil(amount / 500) * 500;
        if (next500 > amount) values.add(next500);

        const next1000 = Math.ceil(amount / 1000) * 1000;
        if (next1000 > amount) values.add(next1000);

        // 2. Thai Banknotes > amount
        [20, 50, 100, 500, 1000].forEach(note => {
            if (note > amount) values.add(note);
        });

        // If no values (e.g. amount >= 1000), provide next 1000 step
        if (values.size === 0) {
            values.add(Math.ceil((amount + 1) / 1000) * 1000);
        }

        return Array.from(values).sort((a, b) => a - b);
    }

    // Cash Change Calculation
    function updateCashChangeDisplay() {
        const totals = store.getCartTotals();
        const tendered = parseFloat(cashInput.value) || 0;
        const change = tendered - totals.grandTotal;

        const changeDisplay = document.getElementById("cash-change-display");
        if (changeDisplay) {
            changeDisplay.textContent = change >= 0 ? `฿${change.toLocaleString(undefined, {minimumFractionDigits: 2})}` : "เงินรับมาไม่พอ";
            changeDisplay.parentElement.className = change >= 0 ? "change-box" : "change-box bg-danger-light text-danger";
        }

        if (confirmPaymentBtn && selectedPayMethod === "cash") {
            confirmPaymentBtn.disabled = change < 0;
        }
    }

    if (cashInput) {
        cashInput.addEventListener("focus", () => {
            cashInput.select();
        });
        cashInput.addEventListener("input", () => {
            isCashInputNew = false;
            updateCashChangeDisplay();
        });
    }

    // Delivery Order Number Touch Numpad Handler
    document.getElementById("delivery-order-numpad")?.addEventListener("click", (e) => {
        const btn = e.target.closest(".delivery-numpad-btn");
        if (!btn) return;
        const inp = document.getElementById("checkout-delivery-order-no");
        if (!inp) return;
        const key = btn.getAttribute("data-key");
        if (key === "clear") {
            inp.value = "";
        } else if (key === "back") {
            inp.value = String(inp.value || "").slice(0, -1);
        } else if (/^\d$/.test(key)) {
            inp.value = String(inp.value || "") + key;
        }
    });

    // Calculator Numpad Keypad Handler
    document.querySelectorAll(".numpad-grid .btn-numpad").forEach(btn => {
        btn.addEventListener("click", () => {
            if (!cashInput) return;
            const key = btn.getAttribute("data-key");
            const currentStr = String(cashInput.value || "");

            if (key === "clear") {
                cashInput.value = "";
                isCashInputNew = false;
            } else if (key === "backspace") {
                if (isCashInputNew) {
                    cashInput.value = "";
                    isCashInputNew = false;
                } else {
                    cashInput.value = currentStr.slice(0, -1);
                }
            } else if (/^[0-9]$/.test(key)) {
                // If input is freshly initialized with default total, replace instead of appending
                if (isCashInputNew || currentStr === "0" || currentStr === "") {
                    cashInput.value = key;
                    isCashInputNew = false;
                } else {
                    cashInput.value = currentStr + key;
                }
            }
            updateCashChangeDisplay();
        });
    });

    // Generate PromptPay QR Code
    function generatePromptPayQR() {
        const totals = store.getCartTotals();
        const target = store.shopInfo.promptPay || "0812345678";
        const payload = PromptPayQR.generatePayload(target, totals.grandTotal);

        const qrcodeContainer = document.getElementById("qrcode-container");
        qrcodeContainer.innerHTML = "";

        if (window.qrcode) {
            const qr = qrcode(0, 'M');
            qr.addData(payload);
            qr.make();
            qrcodeContainer.innerHTML = qr.createImgTag(8);
        }
    }

    // Confirm Payment Click
    confirmPaymentBtn.addEventListener("click", () => {
        const totals = store.getCartTotals();
        let tendered = totals.grandTotal;
        let change = 0;

        if (selectedPayMethod === "cash") {
            tendered = parseFloat(cashInput.value) || totals.grandTotal;
            change = tendered - totals.grandTotal;
        }

        // Complete Order & Save
        activeOrder = store.createOrder(selectedPayMethod, tendered, change);

        // Attach Delivery Agency & Delivery Order Number if applicable
        const activePayObj = (store.shopInfo.paymentMethods || []).find(pm => pm.id === selectedPayMethod);
        if (activeOrder && activePayObj) {
            if (!activeOrder.payment) activeOrder.payment = { method: selectedPayMethod };
            activeOrder.payment.methodName = activePayObj.name;
            if (isDeliveryPaymentMethodObj(activePayObj)) {
                const delivOrderNo = (document.getElementById("checkout-delivery-order-no")?.value || "").trim();
                activeOrder.deliveryAgency = activePayObj.name;
                activeOrder.deliveryOrderNumber = delivOrderNo;
                activeOrder.payment.isDeliveryAgency = true;
                activeOrder.payment.deliveryOrderNumber = delivOrderNo;
            }
            store.save();
        }

        // Auto sync order to Google Sheets if configured
        if (window.posGoogleSync && window.posGoogleSync.isConfigured()) {
            window.posGoogleSync.syncOrder(activeOrder);
        }

        // Hide checkout modal
        checkoutModal.classList.add("hidden");

        // Show Thank You Payment Success Popup Modal
        openSuccessModal(activeOrder);
    });

    // ----------------------------------------------------------------------
    // 4.5. PAYMENT SUCCESS POPUP CONTROLLER
    // ----------------------------------------------------------------------
    const successModal = document.getElementById("modal-success");

    function openSuccessModal(order) {
        if (!order) return;
        const orderIdEl = document.getElementById("success-order-id");
        const detailsEl = document.getElementById("success-payment-details");

        if (orderIdEl) orderIdEl.textContent = `เลขที่บิล: ${order.id}`;

        if (detailsEl) {
            const matchedPm = (store.shopInfo.paymentMethods || []).find(pm => pm.id === order.payment?.method);
            const payMethodLabel = order.deliveryAgency || order.payment?.methodName || matchedPm?.name || {
                cash: "เงินสด (Cash)",
                promptpay: "สแกน QR PromptPay",
                card: "บัตรเครดิต / EDC"
            }[order.payment?.method] || order.payment?.method || "-";
            const delivBadgeHtml = order.deliveryAgency
                ? `<div style="margin-top:0.5rem; padding:0.5rem; background:#e8edff; border:1.5px solid #c5d1fa; border-radius:10px; text-align:center;">
                       <div style="font-size:1rem; font-weight:900; color:#1b234a; letter-spacing:0.05em;">🛵 ${String(order.deliveryAgency).toUpperCase()}</div>
                       ${order.deliveryOrderNumber ? `<div style="font-size:1.15rem; font-weight:900; color:#3b5bdb;">${order.deliveryOrderNumber}</div>` : ''}
                   </div>`
                : "";

            const grandTotal = order.totals ? order.totals.grandTotal : 0;

            if (order.payment?.method === "cash") {
                const tendered = order.payment ? (order.payment.tendered || grandTotal) : grandTotal;
                const change = order.payment ? (order.payment.change || 0) : 0;

                detailsEl.innerHTML = `
                    <div style="display: flex; justify-content: space-between; font-size: 0.9rem; color: var(--text-muted); margin-bottom: 0.25rem;">
                        <span>ยอดรวมชำระ:</span>
                        <strong>฿${grandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}</strong>
                    </div>
                    <div style="display: flex; justify-content: space-between; font-size: 0.9rem; color: var(--text-muted);">
                        <span>รับเงินสดมา:</span>
                        <strong>฿${tendered.toLocaleString(undefined, {minimumFractionDigits: 2})}</strong>
                    </div>
                    <div class="change-highlight">
                        <div class="change-title">เงินทอน (Change)</div>
                        <div class="change-val">฿${change.toLocaleString(undefined, {minimumFractionDigits: 2})}</div>
                    </div>
                `;
            } else {
                detailsEl.innerHTML = `
                    <div style="display: flex; justify-content: space-between; font-size: 0.9rem; color: var(--text-muted);">
                        <span>ชำระผ่าน:</span>
                        <strong>${payMethodLabel}</strong>
                    </div>
                    <div class="amount-highlight">
                        <div class="amount-title">ยอดเงินที่ชำระ (Paid Amount)</div>
                        <div class="amount-val">฿${grandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}</div>
                    </div>
                    ${delivBadgeHtml}
                `;
            }

            let memberInfoHtml = "";
            if (order.member) {
                memberInfoHtml = `
                    <div style="margin-top: 0.75rem; padding: 0.6rem 0.75rem; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: var(--radius-md); font-size: 0.85rem; text-align: center;">
                        <div style="font-weight: 700; color: #1e3a8a;">👤 สมาชิก: ${order.member.name}</div>
                        <div style="color: #3b82f6; font-size: 0.8rem; margin-top: 2px;">
                            📞 ${maskPhoneNumber(order.member.phone)} | แต้มที่ได้รับ: <strong>+${order.member.pointsEarned || 0} แต้ม</strong>
                        </div>
                    </div>
                `;
            } else {
                memberInfoHtml = `
                    <div style="margin-top: 0.75rem;">
                        <button type="button" id="btn-success-attach-member" class="btn btn-secondary btn-sm btn-block">
                            <i data-lucide="user-plus"></i> + บันทึกสมาชิก / สะสมแต้มใส่บิลนี้
                        </button>
                    </div>
                `;
            }
            detailsEl.innerHTML += memberInfoHtml;

            detailsEl.querySelector("#btn-success-attach-member")?.addEventListener("click", () => {
                openMemberSearchModal(order.id);
            });
        }

        refreshIcons();
        if (successModal) successModal.classList.remove("hidden");
    }

    document.getElementById("btn-success-print-receipt")?.addEventListener("click", () => {
        if (successModal) successModal.classList.add("hidden");
        openReceiptModal(activeOrder, "receipt");
    });

    document.getElementById("btn-success-print-order")?.addEventListener("click", () => {
        if (successModal) successModal.classList.add("hidden");
        openReceiptModal(activeOrder, "order");
    });

    document.getElementById("btn-success-print-sticker")?.addEventListener("click", () => {
        if (activeOrder) {
            printOrderStickers(activeOrder);
        }
    });

    // ----------------------------------------------------------------------
    // 5. RECEIPT MODAL & PRINT CONTROLLER
    // ----------------------------------------------------------------------
    const receiptModal = document.getElementById("modal-receipt");
    let currentModalOrder = null;

    function openReceiptModal(order, mode = "receipt") {
        if (!order) return;
        currentModalOrder = order;
        const container = document.getElementById("printable-receipt-slip");
        if (!container) return;

        const modalHeaderTitle = document.querySelector("#modal-receipt .modal-header h3");
        if (modalHeaderTitle) {
            if (mode === "invoice") {
                modalHeaderTitle.innerHTML = `<i data-lucide="file-text"></i> ใบแจ้งหนี้ (Invoice)`;
            } else if (mode === "order") {
                modalHeaderTitle.innerHTML = `<i data-lucide="printer"></i> ใบออเดอร์ (Order Slip)`;
            } else {
                modalHeaderTitle.innerHTML = `<i data-lucide="printer"></i> ใบเสร็จรับเงิน (Receipt)`;
            }
        }

        const dateStr = new Date(order.timestamp || Date.now()).toLocaleString("th-TH");
        const shop = order.shopSnapshot || store.shopInfo;

        const activePrintItems = (order.items || []).filter(item => !item.isDeleted);
        let itemsHtml = activePrintItems.map(item => {
            let optionsText = "";
            if (item.selectedOptions && item.selectedOptions.length > 0) {
                optionsText = item.selectedOptions.map(opt => {
                    const extraStr = opt.priceExtra ? ` (${opt.priceExtra > 0 ? '+' : ''}${opt.priceExtra}฿)` : '';
                    return `• ${opt.choiceName}${extraStr}`;
                }).join(", ");
            }
            return `
                <tr>
                    <td style="width: 55%;">
                        <div>${item.name}</div>
                        ${optionsText ? `<div style="font-size: 11px; color: #555; font-style: italic; margin-top: 1px;">${optionsText}</div>` : ''}
                    </td>
                    <td style="width: 15%; text-align: center;">x${item.qty}</td>
                    <td style="width: 30%; text-align: right;">฿${item.total ? item.total.toLocaleString(undefined, {minimumFractionDigits: 2}) : (item.price * item.qty).toLocaleString(undefined, {minimumFractionDigits: 2})}</td>
                </tr>
            `;
        }).join("");

        const payMethodLabel = {
            cash: "เงินสด (Cash)",
            promptpay: "สแกน QR PromptPay",
            card: "บัตรเครดิต (Credit Card)"
        }[order.payment?.method] || order.payment?.method || "-";

        let headerSubTitle = "";
        if (mode === "invoice") {
            headerSubTitle = `<p style="font-weight:700; font-size:14px; margin-top:2px;">[ ใบแจ้งหนี้ / INVOICE ]</p>`;
        } else if (mode === "order") {
            headerSubTitle = `<p style="font-weight:700; font-size:14px; margin-top:2px;">[ ใบออเดอร์ / ORDER SLIP ]</p>`;
        }

        let summaryHtml = "";
        if (mode === "order") {
            summaryHtml = `
                <div class="receipt-summary-row bold"><span>จำนวนรายการรวม:</span> <span>${order.totals ? order.totals.totalItemCount : order.items.reduce((s,i)=>s+i.qty,0)} ชิ้น</span></div>
            `;
        } else if (mode === "invoice") {
            summaryHtml = `
                <div class="receipt-summary-row"><span>ราคารวม:</span> <span>฿${order.totals.subtotal.toLocaleString(undefined, {minimumFractionDigits: 2})}</span></div>
                ${order.totals.discountAmount > 0 ? `<div class="receipt-summary-row"><span>ส่วนลด:</span> <span>-฿${order.totals.discountAmount.toLocaleString(undefined, {minimumFractionDigits: 2})}</span></div>` : ''}
                ${order.totals.vatAmount > 0 ? `<div class="receipt-summary-row"><span>VAT ${order.totals.vatRate}%:</span> <span>฿${order.totals.vatAmount.toLocaleString(undefined, {minimumFractionDigits: 2})}</span></div>` : ''}
                <div class="receipt-divider"></div>
                <div class="receipt-summary-row bold" style="font-size:15px; color:#4f46e5;"><span>ยอดที่ต้องชำระ:</span> <span>฿${order.totals.grandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}</span></div>
            `;
        } else {
            // mode === "receipt"
            summaryHtml = `
                <div class="receipt-summary-row"><span>ราคารวม:</span> <span>฿${order.totals.subtotal.toLocaleString(undefined, {minimumFractionDigits: 2})}</span></div>
                ${order.totals.discountAmount > 0 ? `<div class="receipt-summary-row"><span>ส่วนลด:</span> <span>-฿${order.totals.discountAmount.toLocaleString(undefined, {minimumFractionDigits: 2})}</span></div>` : ''}
                ${order.totals.vatAmount > 0 ? `<div class="receipt-summary-row"><span>VAT ${order.totals.vatRate}%:</span> <span>฿${order.totals.vatAmount.toLocaleString(undefined, {minimumFractionDigits: 2})}</span></div>` : ''}
                <div class="receipt-summary-row bold"><span>ยอดสุทธิ:</span> <span>฿${order.totals.grandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}</span></div>
                <div class="receipt-divider"></div>
                <div class="receipt-summary-row"><span>ชำระด้วย:</span> <span>${payMethodLabel}</span></div>
                <div class="receipt-summary-row"><span>รับเงินมา:</span> <span>฿${(order.payment?.tendered || 0).toLocaleString(undefined, {minimumFractionDigits: 2})}</span></div>
                <div class="receipt-summary-row"><span>เงินทอน:</span> <span>฿${(order.payment?.change || 0).toLocaleString(undefined, {minimumFractionDigits: 2})}</span></div>
            `;
        }

        let memberReceiptHtml = "";
        if (order.member) {
            const memName = order.member.name || "-";
            const maskedPhone = maskPhoneNumber(order.member.phone);
            const pointsEarned = order.member.pointsEarned || 0;
            const pointsRedeemed = order.member.pointsRedeemed || 0;
            const currentPoints = order.member.currentPoints !== undefined ? order.member.currentPoints : ((order.member.previousPoints || 0) + pointsEarned - pointsRedeemed);

            memberReceiptHtml = `
                <div class="receipt-divider"></div>
                <div class="receipt-member-box">
                    <div class="receipt-member-row"><span>ชื่อสมาชิก :</span> <strong>${memName}</strong></div>
                    <div class="receipt-member-row"><span>เบอร์โทรศัพท์ :</span> <span>${maskedPhone}</span></div>
                    ${pointsRedeemed > 0 ? `<div class="receipt-member-row" style="color:#d97706;"><span>แต้มที่ใช้แลก :</span> <span>-${pointsRedeemed} แต้ม</span></div>` : ''}
                    <div class="receipt-member-row"><span>แต้มที่จะได้รับ :</span> <span>+${pointsEarned} แต้ม</span></div>
                    <div class="receipt-member-row bold"><span>แต้มปัจจุบัน :</span> <span>${currentPoints} แต้ม</span></div>
                </div>
            `;
        }

        const topLogoHtml = shop.receiptHeaderLogo ? `
            <div class="receipt-logo-container">
                <img class="receipt-logo-top" src="${shop.receiptHeaderLogo}" style="width: ${shop.receiptHeaderLogoWidth || 50}%;">
            </div>
        ` : '';

        const bottomImgHtml = shop.receiptFooterImage ? `
            <div class="receipt-footer-img-container">
                <img class="receipt-footer-img" src="${shop.receiptFooterImage}" style="width: ${shop.receiptFooterImageWidth || 50}%;">
            </div>
        ` : '';

        // Check if Order Slip in Split Mode
        let orderContentHtml = '';
        if (mode === "order" && store.shopInfo.printerOrder?.mode === "split" && activePrintItems.length > 1) {
            orderContentHtml = `
                <div style="font-size: 11px; text-align: center; color: #555; margin-bottom: 6px;">[ โหมดพิมพ์แยก 1 ออเดอร์ต่อ 1 ใบ ]</div>
                ${activePrintItems.map((item, idx) => {
                    let optText = "";
                    if (item.selectedOptions && item.selectedOptions.length > 0) {
                        optText = item.selectedOptions.map(opt => `• ${opt.choiceName}`).join(", ");
                    }
                    return `
                        <div style="border: 1px dashed #000; padding: 8px; margin-bottom: 8px; border-radius: 4px;">
                            <div style="display: flex; justify-content: space-between; font-weight: bold; font-size: 13px;">
                                <span>#${idx + 1} ${item.name}</span>
                                <span>x${item.qty}</span>
                            </div>
                            ${optText ? `<div style="font-size: 11px; color: #555; font-style: italic; margin-top: 2px;">${optText}</div>` : ''}
                        </div>
                    `;
                }).join("")}
            `;
        } else {
            orderContentHtml = `
                <table class="receipt-items-table">
                    <thead>
                        <tr>
                            <th>รายการ</th>
                            <th style="text-align: center;">จำนวน</th>
                            <th style="text-align: right;">รวม</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${itemsHtml}
                    </tbody>
                </table>
            `;
        }

        if (shop.receiptPaperSize === "58mm") {
            container.classList.add("paper-58mm");
        } else {
            container.classList.remove("paper-58mm");
        }

        let headerShopInfoHtml = '';
        if (shop.name) {
            headerShopInfoHtml += `<h2>${shop.name}</h2>`;
        }
        if (headerSubTitle) {
            headerShopInfoHtml += headerSubTitle;
        }
        if (shop.branch) {
            headerShopInfoHtml += `<p>${shop.branch}</p>`;
        }
        if (shop.phone) {
            headerShopInfoHtml += `<p>โทร: ${shop.phone}</p>`;
        }
        if (shop.taxId) {
            headerShopInfoHtml += `<p>Tax ID: ${shop.taxId}</p>`;
        }

        let footerShopInfoHtml = '';
        if (mode !== "order" && shop.receiptFooter) {
            footerShopInfoHtml = `
                <div class="receipt-footer">
                    <p>${shop.receiptFooter}</p>
                </div>
            `;
        }

        const deliveryAgencyName = order.deliveryAgency || (order.payment?.isDeliveryAgency ? (order.payment.methodName || "") : "");
        const deliveryOrderNo = order.deliveryOrderNumber || order.payment?.deliveryOrderNumber || "";
        const deliveryBannerHtml = deliveryAgencyName ? `
            <div class="receipt-delivery-banner" style="text-align: center; padding: 8px 4px; margin: 6px 0; border-top: 2px dashed #000; border-bottom: 2px dashed #000;">
                <div style="font-size: 22px; font-weight: 900; letter-spacing: 0.06em; line-height: 1.2; color: #000;">${String(deliveryAgencyName).toUpperCase()}</div>
                ${deliveryOrderNo ? `<div style="font-size: 26px; font-weight: 900; margin-top: 2px; line-height: 1.15; color: #000;">${deliveryOrderNo}</div>` : ''}
            </div>
        ` : '';

        container.innerHTML = `
            ${topLogoHtml}
            <div class="receipt-header">
                ${headerShopInfoHtml}
            </div>

            ${deliveryBannerHtml}

            <div class="receipt-divider"></div>

            <div class="receipt-meta">
                <div class="receipt-meta-row"><span>เลขที่:</span> <strong>${order.id}</strong></div>
                <div class="receipt-meta-row"><span>วันที่:</span> <span>${dateStr}</span></div>
                <div class="receipt-meta-row"><span>ประเภท:</span> <span>${order.orderType === 'dine-in' ? 'ทานที่ร้าน' : 'กลับบ้าน'}</span></div>
            </div>

            <div class="receipt-divider"></div>

            ${orderContentHtml}

            <div class="receipt-divider"></div>

            <div class="receipt-summary">
                ${summaryHtml}
            </div>

            ${mode !== "order" ? memberReceiptHtml : ''}

            ${footerShopInfoHtml}

            ${bottomImgHtml}
        `;

        const btnPrintReceipt = document.getElementById("btn-print-receipt");
        if (btnPrintReceipt) {
            if (mode === "invoice") {
                btnPrintReceipt.innerHTML = `<i data-lucide="printer"></i> พิมพ์ใบแจ้งหนี้ (Print)`;
            } else if (mode === "order") {
                btnPrintReceipt.innerHTML = `<i data-lucide="printer"></i> พิมพ์ใบออเดอร์ (Print)`;
            } else {
                btnPrintReceipt.innerHTML = `<i data-lucide="printer"></i> พิมพ์ใบเสร็จ (Print)`;
            }
        }

        refreshIcons();
        receiptModal.classList.remove("hidden");
    }

    // =========================================================================
    // 📶 PWA OFFLINE SERVICE WORKER & ANDROID BUILT-IN THERMAL PRINTER ENGINE
    // =========================================================================
    function updateNetworkStatusPill() {
        const pill = document.getElementById("pwa-network-status");
        if (!pill) return;
        const isOnline = navigator.onLine !== false;
        if (isOnline) {
            pill.textContent = "🟢 ออนไลน์";
            pill.style.background = "#ecfdf5";
            pill.style.color = "#047857";
            pill.style.borderColor = "#a7f3d0";
        } else {
            pill.textContent = "🟠 ออฟไลน์ (ขายต่อได้ปกติ)";
            pill.style.background = "#fffbeb";
            pill.style.color = "#b45309";
            pill.style.borderColor = "#fcd34d";
        }
    }

    function initPwaOfflineSupport() {
        updateNetworkStatusPill();
        window.addEventListener("online", () => {
            updateNetworkStatusPill();
            if (typeof showToast === "function") showToast("🟢 กลับมาออนไลน์แล้ว — พร้อมซิงค์ข้อมูลขึ้น Cloud", "success");
        });
        window.addEventListener("offline", () => {
            updateNetworkStatusPill();
            if (typeof showToast === "function") showToast("🟠 โหมดออฟไลน์ — ขายของและบันทึกบิลในเครื่องได้ตามปกติ", "warning");
        });

        if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
            navigator.serviceWorker.register("./sw.js").then((reg) => {
                window.__nimbusSwReg = reg;
            }).catch((err) => {
                console.warn("[PWA] Service Worker registration skipped:", err);
            });
        }

        document.getElementById("btn-pwa-check-update")?.addEventListener("click", async () => {
            if (!navigator.onLine) {
                if (typeof showToast === "function") showToast("🟠 กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนตรวจสอบอัปเดต", "warning");
                return;
            }
            try {
                if (window.__nimbusSwReg) {
                    await window.__nimbusSwReg.update();
                }
                if (typeof showToast === "function") showToast("🔄 กำลังรีโหลดเวอร์ชันล่าสุด...", "info");
                setTimeout(() => location.reload(true), 400);
            } catch (e) {
                location.reload();
            }
        });
    }

    function buildThermalReceiptCanvasDataUrl(orderObj = null, isTestPrint = false) {
        const shop = (store && store.shopInfo) ? store.shopInfo : {};
        const paperSize = shop.receiptPaperSize || "80mm";
        const width = paperSize === "58mm" ? 384 : 576;
        const pad = paperSize === "58mm" ? 14 : 20;
        const baseFont = paperSize === "58mm" ? 19 : 24;
        const smallFont = paperSize === "58mm" ? 15 : 19;
        const titleFont = paperSize === "58mm" ? 24 : 30;
        const lineH = paperSize === "58mm" ? 26 : 32;

        const lines = [];
        lines.push({ text: shop.name || "Nimbus Coffee and Chill", align: "center", font: `bold ${titleFont}px Tahoma, sans-serif`, extraH: 10 });
        if (shop.address) lines.push({ text: shop.address, align: "center", font: `${smallFont}px Tahoma, sans-serif` });
        if (shop.phone) lines.push({ text: `โทร: ${shop.phone}`, align: "center", font: `${smallFont}px Tahoma, sans-serif` });
        lines.push({ divider: true });

        if (isTestPrint) {
            lines.push({ text: `🧪 ทดสอบเครื่องพิมพ์ (${paperSize})`, align: "center", font: `bold ${baseFont}px Tahoma, sans-serif` });
            lines.push({ text: "ทดสอบภาษาไทย: ก้ ปี้ อึ๊ อื๋ โอ๊ย ฿1,234.50", align: "center", font: `${smallFont}px Tahoma, sans-serif` });
            lines.push({ text: `เวลา: ${new Date().toLocaleString("th-TH")}`, align: "center", font: `${smallFont}px Tahoma, sans-serif` });
            lines.push({ divider: true });
            lines.push({ left: "Iced Latte (หวาน 50%)", right: "75.00", font: `${baseFont}px Tahoma, sans-serif` });
            lines.push({ left: "Cloud Matcha x1", right: "95.00", font: `${baseFont}px Tahoma, sans-serif` });
            lines.push({ divider: true });
            lines.push({ left: "ยอดสุทธิ (TEST)", right: "฿170.00", font: `bold ${baseFont + 2}px Tahoma, sans-serif` });
            lines.push({ divider: true });
            lines.push({ text: "✅ เครื่องพิมพ์พร้อมใช้งาน 100%", align: "center", font: `bold ${smallFont}px Tahoma, sans-serif` });
        } else if (orderObj) {
            const delivAgency = orderObj.deliveryAgency || (orderObj.payment?.isDeliveryAgency ? (orderObj.payment.methodName || "") : "");
            const delivNo = orderObj.deliveryOrderNumber || orderObj.payment?.deliveryOrderNumber || "";
            if (delivAgency) {
                lines.push({ text: String(delivAgency).toUpperCase(), align: "center", font: `bold ${titleFont + 8}px Tahoma, sans-serif`, extraH: 10 });
                if (delivNo) {
                    lines.push({ text: String(delivNo), align: "center", font: `bold ${titleFont + 14}px Tahoma, sans-serif`, extraH: 14 });
                }
                lines.push({ divider: true });
            }
            const dtStr = orderObj.timestamp ? new Date(orderObj.timestamp).toLocaleString("th-TH") : new Date().toLocaleString("th-TH");
            lines.push({ left: `บิล: ${orderObj.orderNumber || orderObj.id || "-"}`, right: dtStr, font: `${smallFont}px Tahoma, sans-serif` });
            lines.push({ divider: true });
            (orderObj.items || []).forEach(it => {
                const qty = it.qty || 1;
                const price = (parseFloat(it.price || it.unitPrice || 0) * qty).toFixed(2);
                lines.push({ left: `${it.name || "สินค้า"} x${qty}`, right: price, font: `${baseFont}px Tahoma, sans-serif` });
                if (it.optionsText) {
                    lines.push({ text: `  • ${it.optionsText}`, align: "left", font: `${smallFont - 1}px Tahoma, sans-serif` });
                }
            });
            lines.push({ divider: true });
            const totalNum = parseFloat(orderObj.total || orderObj.grandTotal || 0).toFixed(2);
            lines.push({ left: "ยอดรวมสุทธิ", right: `฿${totalNum}`, font: `bold ${baseFont + 4}px Tahoma, sans-serif`, extraH: 6 });
            const payLabel = orderObj.paymentMethod === "cash" ? "เงินสด" : (orderObj.paymentMethod === "promptpay" ? "สแกน QR / โอน" : (orderObj.paymentMethod || "-"));
            lines.push({ left: "ชำระโดย", right: payLabel, font: `${smallFont}px Tahoma, sans-serif` });
            if (shop.receiptFooter) {
                lines.push({ divider: true });
                lines.push({ text: shop.receiptFooter, align: "center", font: `${smallFont}px Tahoma, sans-serif` });
            }
        }

        const totalHeight = pad * 2 + lines.reduce((acc, l) => acc + (l.divider ? 18 : (lineH + (l.extraH || 0))), 0) + 32;
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = totalHeight;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, totalHeight);
        ctx.fillStyle = "#000000";
        ctx.textBaseline = "top";

        let y = pad;
        lines.forEach(l => {
            if (l.divider) {
                ctx.beginPath();
                ctx.setLineDash([6, 4]);
                ctx.moveTo(pad, y + 8);
                ctx.lineTo(width - pad, y + 8);
                ctx.strokeStyle = "#000000";
                ctx.lineWidth = 1.5;
                ctx.stroke();
                ctx.setLineDash([]);
                y += 18;
                return;
            }
            ctx.font = l.font || `${baseFont}px Tahoma, sans-serif`;
            if (l.left !== undefined || l.right !== undefined) {
                ctx.textAlign = "left";
                ctx.fillText(String(l.left || ""), pad, y, width - pad * 2 - 90);
                ctx.textAlign = "right";
                ctx.fillText(String(l.right || ""), width - pad, y);
            } else {
                ctx.textAlign = l.align || "left";
                const x = l.align === "center" ? width / 2 : (l.align === "right" ? width - pad : pad);
                ctx.fillText(String(l.text || ""), x, y, width - pad * 2);
            }
            y += lineH + (l.extraH || 0);
        });

        return canvas.toDataURL("image/png");
    }

    // Auto-enable Android Low-RAM Lite Mode (disables GPU blur/heavy shadows on 4GB RAM Android POS)
    (function enableAndroidLiteModeIfNeeded() {
        try {
            const isAndroid = /Android/i.test(navigator.userAgent || "");
            const lowRam = typeof navigator.deviceMemory === "number" && navigator.deviceMemory <= 4;
            if (isAndroid || lowRam) {
                document.body.classList.add("android-lite-mode");
            }
        } catch (e) {}
    })();

    function sendCanvasToRawBT(dataUrl) {
        const b64 = String(dataUrl || "").replace(/^data:image\/png;base64,/, "");
        if (!b64) return false;
        window.location.href = `rawbt:data:image/png;base64,${b64}`;
        return true;
    }

    function printCurrentReceiptSmart(orderObj = null, isTestPrint = false) {
        const isAndroid = /Android/i.test(navigator.userAgent || "");
        const paperSize = (store && store.shopInfo && store.shopInfo.receiptPaperSize) || "80mm";
        const paperWidthMm = paperSize === "58mm" ? 58 : 80;

        // 1) PRIORITY 1: Native NimbusPOS Android APK Direct ESC/POS Thermal Printer (like Loyverse — NO A4 dialog!)
        if (window.NimbusAndroid && typeof window.NimbusAndroid.printReceiptImage === "function") {
            try {
                const imgUrl = buildThermalReceiptCanvasDataUrl(orderObj, isTestPrint);
                const b64 = String(imgUrl || "").replace(/^data:image\/png;base64,/, "");
                const resJson = window.NimbusAndroid.printReceiptImage(b64, paperWidthMm);
                let parsed = null;
                try { parsed = JSON.parse(resJson || "{}"); } catch (e) {}
                if (parsed && parsed.ok) {
                    if (typeof showToast === "function") {
                        showToast(`🖨️ พิมพ์ใบเสร็จออกเครื่องพิมพ์ (${parsed.printer || "Thermal"}) เรียบร้อยแล้ว`, "success", 2400);
                    }
                    return;
                } else {
                    const errMsg = (parsed && parsed.error) ? parsed.error : "ยังไม่ได้เชื่อมต่อเครื่องพิมพ์";
                    if (typeof showToast === "function") {
                        showToast(`⚠️ ${errMsg} — กำลังเปิดหน้าเลือกเครื่องพิมพ์...`, "warning", 3500);
                    }
                    if (typeof window.NimbusAndroid.openPrinterPicker === "function") {
                        window.NimbusAndroid.openPrinterPicker();
                    }
                    return;
                }
            } catch (err) {
                console.warn("[NimbusAndroid Print Error]", err);
            }
        }

        // 2) PRIORITY 2: Android Chrome (outside APK) — default to RawBT Thermal Printer instead of ISO A4 dialog!
        const savedMode = (store && store.shopInfo && store.shopInfo.androidPrintMode) || "";
        const mode = isAndroid
            ? (savedMode === "standard_pc" ? "standard" : "rawbt_image")
            : (savedMode || document.getElementById("set-android-print-mode")?.value || "standard");

        if (mode === "rawbt_image") {
            try {
                const imgUrl = buildThermalReceiptCanvasDataUrl(orderObj, isTestPrint);
                sendCanvasToRawBT(imgUrl);
                if (typeof showToast === "function") {
                    showToast("🖨️ ส่งภาพใบเสร็จเข้าเครื่องพิมพ์ใบเสร็จ Android (RawBT) แล้ว — หรือติดตั้งแอป NimbusPOS.apk เพื่อพิมพ์ตรงแบบ Loyverse", "success", 3800);
                }
                return;
            } catch (err) {
                console.warn("[RawBT Print Fallback]", err);
                if (typeof showToast === "function") {
                    showToast("⚠️ ส่ง RawBT ไม่สำเร็จ — สลับไปใช้การพิมพ์มาตรฐานแทน", "warning");
                }
            }
        }
        if (isTestPrint) {
            const imgUrl = buildThermalReceiptCanvasDataUrl(null, true);
            const w = window.open("", "_blank");
            if (w) {
                w.document.write(`<!DOCTYPE html><html><body style="margin:0;text-align:center;"><img src="${imgUrl}" style="max-width:100%;" onload="window.print()"></body></html>`);
                w.document.close();
            } else {
                window.print();
            }
            return;
        }
        window.print();
    }

    window.nimbusPrinter = {
        buildThermalReceiptCanvasDataUrl,
        printCurrentReceiptSmart
    };

    initPwaOfflineSupport();

    document.getElementById("btn-native-printer-picker")?.addEventListener("click", () => {
        if (window.NimbusAndroid && typeof window.NimbusAndroid.openPrinterPicker === "function") {
            window.NimbusAndroid.openPrinterPicker();
        } else if (typeof showToast === "function") {
            showToast("📱 ปุ่มนี้ใช้สำหรับเลือกเครื่องพิมพ์ตรงในแอป NimbusPOS.apk บนเครื่อง Android POS ครับ", "info", 3500);
        }
    });

    document.getElementById("btn-test-android-printer")?.addEventListener("click", () => {
        printCurrentReceiptSmart(null, true);
    });

    document.getElementById("btn-print-receipt")?.addEventListener("click", () => {
        printCurrentReceiptSmart(currentModalOrder || activeOrder || null, false);
    });

    document.getElementById("btn-print-order-stickers")?.addEventListener("click", () => {
        const orderToPrint = currentModalOrder || activeOrder;
        if (orderToPrint) {
            printOrderStickers(orderToPrint);
        } else {
            alert("ไม่พบข้อมูลออเดอร์สำหรับพิมพ์สติกเกอร์");
        }
    });

    // Close Modals Helper
    document.querySelectorAll("[data-close]").forEach(btn => {
        btn.addEventListener("click", () => {
            const targetModalId = btn.getAttribute("data-close");
            const modal = document.getElementById(targetModalId);
            if (modal) modal.classList.add("hidden");
        });
    });

    // ----------------------------------------------------------------------
    // 6. SALES HISTORY VIEW CONTROLLER & DATE RANGE PICKER
    // ----------------------------------------------------------------------
    function getStartOfDay(d = new Date()) {
        const date = new Date(d);
        date.setHours(0, 0, 0, 0);
        return date;
    }

    function getEndOfDay(d = new Date()) {
        const date = new Date(d);
        date.setHours(23, 59, 59, 999);
        return date;
    }

    function formatShortThaiDate(d) {
        if (!d) return "";
        const day = d.getDate();
        const months = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
        const month = months[d.getMonth()];
        const year = d.getFullYear() + 543;
        return `${day} ${month} ${year}`;
    }

    function formatFullThaiDate(d) {
        if (!d) return "";
        const day = d.getDate();
        const months = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
        const month = months[d.getMonth()];
        const year = d.getFullYear() + 543;
        return `${day} ${month} ${year}`;
    }

    function parseOrderTimestamp(ts) {
        if (!ts) return new Date();
        if (ts instanceof Date) return ts;
        if (typeof ts === "number") return new Date(ts);
        if (typeof ts === "string") {
            const trimmed = ts.trim();
            if (/^\d+$/.test(trimmed)) {
                return new Date(Number(trimmed));
            }
            const parsed = new Date(trimmed);
            if (!isNaN(parsed.getTime())) return parsed;
        }
        return new Date();
    }

    function getOrderGrandTotal(order) {
        if (!order) return 0;
        if (order.totals && order.totals.grandTotal !== undefined && !isNaN(Number(order.totals.grandTotal))) {
            return Number(order.totals.grandTotal);
        }
        if (order.grandTotal !== undefined && !isNaN(Number(order.grandTotal))) {
            return Number(order.grandTotal);
        }
        if (order.total !== undefined && !isNaN(Number(order.total))) {
            return Number(order.total);
        }
        if (order.items && Array.isArray(order.items)) {
            return order.items.reduce((s, i) => s + ((Number(i.price) || 0) * (Number(i.qty) || 1)), 0);
        }
        return 0;
    }

    function formatOrderDate(ts) {
        try {
            const dateObj = parseOrderTimestamp(ts);
            const t = dateObj.getTime();
            if (isNaN(t)) return "-";
            return dateObj.toLocaleDateString("th-TH") + " " + dateObj.toLocaleTimeString("th-TH", {hour: '2-digit', minute:'2-digit'});
        } catch (e) {
            return "-";
        }
    }

    function getPresetDateRange(presetKey) {
        const now = new Date();
        let start, end;

        if (presetKey === "today") {
            start = getStartOfDay(now);
            end = getEndOfDay(now);
        } else if (presetKey === "yesterday") {
            const yest = new Date(now);
            yest.setDate(now.getDate() - 1);
            start = getStartOfDay(yest);
            end = getEndOfDay(yest);
        } else if (presetKey === "this-week") {
            // Monday to Sunday of current week
            const dayOfWeek = (now.getDay() + 6) % 7; // Mon=0, Sun=6
            const mon = new Date(now);
            mon.setDate(now.getDate() - dayOfWeek);
            const sun = new Date(mon);
            sun.setDate(mon.getDate() + 6);
            start = getStartOfDay(mon);
            end = getEndOfDay(sun);
        } else if (presetKey === "past-7-days") {
            const past7 = new Date(now);
            past7.setDate(now.getDate() - 6);
            start = getStartOfDay(past7);
            end = getEndOfDay(now);
        } else if (presetKey === "this-month") {
            start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
            end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
        } else if (presetKey === "last-month") {
            start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
            end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
        } else if (presetKey === "this-year") {
            start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
            end = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
        } else if (presetKey === "last-year") {
            start = new Date(now.getFullYear() - 1, 0, 1, 0, 0, 0, 0);
            end = new Date(now.getFullYear() - 1, 11, 31, 23, 59, 59, 999);
        } else if (presetKey === "custom") {
            start = pendingStartDate ? getStartOfDay(pendingStartDate) : getStartOfDay(now);
            end = pendingEndDate ? getEndOfDay(pendingEndDate) : getEndOfDay(now);
        } else if (presetKey === "all") {
            start = new Date(2000, 0, 1, 0, 0, 0, 0);
            end = new Date(2099, 11, 31, 23, 59, 59, 999);
        } else {
            start = getStartOfDay(now);
            end = getEndOfDay(now);
        }

        return { startDate: start, endDate: end };
    }

    // Default Date Range state: Today
    let historyDateRange = {
        startDate: getStartOfDay(new Date()),
        endDate: getEndOfDay(new Date()),
        preset: "today"
    };

    // Bulk Select Orders State
    let isHistoryBulkSelectMode = false;
    let selectedOrderIds = new Set();

    // Date Picker Modal state
    let calendarViewMonth = new Date();
    let pendingStartDate = new Date(historyDateRange.startDate);
    let pendingEndDate = new Date(historyDateRange.endDate);
    let pendingPreset = historyDateRange.preset;

    // Date Range Picker Popover Handlers
    const datePickerModal = document.getElementById("modal-date-range-picker");
    const dateTriggerBtns = document.querySelectorAll("#btn-open-date-picker, #btn-date-range-trigger, .date-range-trigger-btn");

    dateTriggerBtns.forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            if (!datePickerModal) return;
            const isOpen = !datePickerModal.classList.contains("hidden");
            if (!isOpen) {
                pendingStartDate = new Date(historyDateRange.startDate);
                pendingEndDate = new Date(historyDateRange.endDate);
                pendingPreset = historyDateRange.preset;
                calendarViewMonth = new Date(pendingStartDate || new Date());
                updateDatePickerUI();

                const wrapper = btn.closest(".date-range-dropdown-wrapper") || btn.closest(".popover-wrapper") || btn.parentElement;
                if (wrapper && !wrapper.contains(datePickerModal)) {
                    wrapper.appendChild(datePickerModal);
                }

                // Dynamic Smart Positioning: Calculate left/right alignment based on viewport boundary
                setTimeout(() => {
                    const rect = btn.getBoundingClientRect();
                    const viewportWidth = window.innerWidth;
                    // If popover width (approx 680px) extending right exceeds viewport, align to right; else align to left
                    if (rect.left + 680 > viewportWidth - 20 && rect.right - 680 > 0) {
                        datePickerModal.style.left = "auto";
                        datePickerModal.style.right = "0";
                    } else {
                        datePickerModal.style.left = "0";
                        datePickerModal.style.right = "auto";
                    }
                }, 0);
            }
            datePickerModal.classList.toggle("hidden", isOpen);
        });
    });

    document.addEventListener("click", (e) => {
        if (!datePickerModal) return;
        const isTrigger = Array.from(dateTriggerBtns).some(b => b.contains(e.target));
        if (!isTrigger && !datePickerModal.contains(e.target)) {
            datePickerModal.classList.add("hidden");
        }
    });

    if (datePickerModal) {
        datePickerModal.addEventListener("click", (e) => {
            e.stopPropagation();
        });
    }

    document.getElementById("btn-close-date-picker")?.addEventListener("click", () => {
        if (datePickerModal) datePickerModal.classList.add("hidden");
    });

    document.getElementById("btn-cancel-date-range")?.addEventListener("click", () => {
        if (datePickerModal) datePickerModal.classList.add("hidden");
    });

    // Month Navigation
    document.getElementById("cal-prev-month")?.addEventListener("click", () => {
        calendarViewMonth.setMonth(calendarViewMonth.getMonth() - 1);
        renderCalendarGrid();
    });

    document.getElementById("cal-next-month")?.addEventListener("click", () => {
        calendarViewMonth.setMonth(calendarViewMonth.getMonth() + 1);
        renderCalendarGrid();
    });

    // Preset Buttons click handlers
    const presetBtns = document.querySelectorAll(".btn-preset");
    presetBtns.forEach(btn => {
        btn.addEventListener("click", () => {
            const presetKey = btn.getAttribute("data-preset");
            if (presetKey === "custom") {
                pendingPreset = "custom";
                updateDatePickerUI();
                return;
            }
            const range = getPresetDateRange(presetKey);
            pendingStartDate = range.startDate;
            pendingEndDate = range.endDate;
            pendingPreset = presetKey;
            calendarViewMonth = new Date(pendingStartDate);
            updateDatePickerUI();
        });
    });

    // Apply Button handler
    document.getElementById("btn-apply-date-range")?.addEventListener("click", () => {
        historyDateRange.startDate = getStartOfDay(pendingStartDate);
        historyDateRange.endDate = getEndOfDay(pendingEndDate || pendingStartDate);
        historyDateRange.preset = pendingPreset;

        updateHistoryDateRangeLabel();
        if (datePickerModal) datePickerModal.classList.add("hidden");
        renderHistoryView();
    });

    function updateHistoryDateRangeLabel() {
        const labelEls = document.querySelectorAll("#history-date-range-label, #date-range-display-text");
        if (labelEls.length === 0) return;

        const presetNames = {
            "today": "ปัจจุบัน (วันนี้)",
            "yesterday": "เมื่อวาน",
            "this-week": "อาทิตย์นี้",
            "past-7-days": "7 วันที่แล้ว",
            "this-month": "เดือนนี้",
            "last-month": "เดือนที่แล้ว",
            "this-year": "ปีนี้",
            "last-year": "ปีที่แล้ว",
            "custom": "กำหนดช่วงเวลาเอง",
            "all": "ทั้งหมด (ไม่จำกัดวัน)"
        };

        const startStr = formatShortThaiDate(historyDateRange.startDate);
        const endStr = formatShortThaiDate(historyDateRange.endDate);

        let text = "";
        if (historyDateRange.preset && presetNames[historyDateRange.preset]) {
            text = `${presetNames[historyDateRange.preset]} (${startStr}${startStr !== endStr ? ' - ' + endStr : ''})`;
        } else {
            if (startStr === endStr) {
                text = startStr;
            } else {
                text = `${startStr} - ${endStr}`;
            }
        }

        labelEls.forEach(el => {
            el.textContent = text;
        });
    }

    function updateDatePickerUI() {
        // Update Preset Buttons Active State
        presetBtns.forEach(btn => {
            const key = btn.getAttribute("data-preset");
            btn.classList.toggle("active", key === pendingPreset);
        });

        // Update Range Display Box
        const displayEl = document.getElementById("dp-selected-range-display");
        const subEl = document.getElementById("dp-selected-range-sub");

        if (displayEl && subEl) {
            if (!pendingStartDate) {
                displayEl.textContent = "--/--/----";
                subEl.textContent = "คลิกเลือกวัน A และวัน B ในปฏิทิน";
            } else if (!pendingEndDate || getStartOfDay(pendingStartDate).getTime() === getStartOfDay(pendingEndDate).getTime()) {
                displayEl.textContent = formatFullThaiDate(pendingStartDate);
                subEl.textContent = "เลือก 1 วัน (วัน A)";
            } else {
                const s = pendingStartDate < pendingEndDate ? pendingStartDate : pendingEndDate;
                const e = pendingStartDate < pendingEndDate ? pendingEndDate : pendingStartDate;
                displayEl.textContent = `${formatShortThaiDate(s)} - ${formatShortThaiDate(e)}`;
                subEl.textContent = `ช่วงเวลา ${Math.round((getStartOfDay(e) - getStartOfDay(s))/(1000*60*60*24)) + 1} วัน`;
            }
        }

        renderCalendarGrid();
    }

    function renderCalendarGrid() {
        const monthLabel = document.getElementById("cal-month-year-label");
        const daysGrid = document.getElementById("calendar-days-grid");
        if (!daysGrid) return;

        const monthsTH = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
        const year = calendarViewMonth.getFullYear();
        const month = calendarViewMonth.getMonth();

        if (monthLabel) {
            monthLabel.textContent = `${monthsTH[month]} ${year + 543}`;
        }

        daysGrid.innerHTML = "";

        // First day of month & Days in month
        const firstDayOfMonth = new Date(year, month, 1);
        const lastDayOfMonth = new Date(year, month + 1, 0);

        // Day of week for 1st day (0 = Mon, 6 = Sun)
        const startDayOfWeek = (firstDayOfMonth.getDay() + 6) % 7;

        // Empty padding cells
        for (let i = 0; i < startDayOfWeek; i++) {
            const emptyCell = document.createElement("div");
            emptyCell.className = "cal-day empty";
            daysGrid.appendChild(emptyCell);
        }

        const today = getStartOfDay(new Date());

        // Actual Day Cells
        for (let day = 1; day <= lastDayOfMonth.getDate(); day++) {
            const currentDate = new Date(year, month, day);
            const currentDateStart = getStartOfDay(currentDate);

            const dayCell = document.createElement("div");
            dayCell.className = "cal-day";
            dayCell.textContent = day;

            if (currentDateStart.getTime() === today.getTime()) {
                dayCell.classList.add("is-today");
            }

            // Check Range Selection
            const startTS = pendingStartDate ? getStartOfDay(pendingStartDate).getTime() : null;
            const endTS = pendingEndDate ? getStartOfDay(pendingEndDate).getTime() : null;
            const curTS = currentDateStart.getTime();

            if (startTS && !endTS) {
                if (curTS === startTS) {
                    dayCell.classList.add("range-start", "range-end");
                }
            } else if (startTS && endTS) {
                const minTS = Math.min(startTS, endTS);
                const maxTS = Math.max(startTS, endTS);

                if (curTS === minTS && curTS === maxTS) {
                    dayCell.classList.add("range-start", "range-end");
                } else if (curTS === minTS) {
                    dayCell.classList.add("range-start");
                } else if (curTS === maxTS) {
                    dayCell.classList.add("range-end");
                } else if (curTS > minTS && curTS < maxTS) {
                    dayCell.classList.add("in-range");
                }
            }

            dayCell.addEventListener("click", () => {
                if (!pendingStartDate || (pendingStartDate && pendingEndDate)) {
                    // First click: select Date A
                    pendingStartDate = currentDate;
                    pendingEndDate = null;
                    pendingPreset = "custom";
                } else {
                    // Second click: select Date B
                    if (currentDate < pendingStartDate) {
                        // Swap prevention: A > B -> swap A and B
                        pendingEndDate = pendingStartDate;
                        pendingStartDate = currentDate;
                    } else {
                        pendingEndDate = currentDate;
                    }
                    pendingPreset = "custom";
                }
                updateDatePickerUI();
            });

            daysGrid.appendChild(dayCell);
        }
    }

    // Main Sales History View Controller
    function renderHistoryView() {
        const tableBodies = document.querySelectorAll("#history-orders-table");
        if (tableBodies.length === 0) return;

        updateHistoryDateRangeLabel();

        const searchInputs = document.querySelectorAll("#history-search-input");
        let searchQuery = "";
        searchInputs.forEach(si => {
            if (si.value.trim()) searchQuery = si.value.trim().toLowerCase();
        });

        const startTime = historyDateRange.startDate ? historyDateRange.startDate.getTime() : 0;
        const endTime = historyDateRange.endDate ? historyDateRange.endDate.getTime() : Date.now();

        // Filter orders by date range safely using parseOrderTimestamp
        const filteredOrders = (store.orders || []).filter(order => {
            const orderDate = parseOrderTimestamp(order.timestamp);
            const t = orderDate.getTime();
            if (isNaN(t)) return true; // Fallback: keep valid orders if timestamp was raw
            return t >= startTime && t <= endTime;
        });

        // Split completed vs cancelled
        const completedOrders = filteredOrders.filter(o => o.status !== "cancelled");
        const cancelledOrders = filteredOrders.filter(o => o.status === "cancelled");

        const totalRevenue = completedOrders.reduce((sum, o) => sum + getOrderGrandTotal(o), 0);
        const cashRevenue = completedOrders.filter(o => (o.payment?.method || o.paymentMethod || "cash") === "cash").reduce((sum, o) => sum + getOrderGrandTotal(o), 0);
        const promptPayRevenue = completedOrders.filter(o => (o.payment?.method || o.paymentMethod || "") === "promptpay").reduce((sum, o) => sum + getOrderGrandTotal(o), 0);

        const totalBillsCount = filteredOrders.length; // Paid + Cancelled
        const paidBillsCount = completedOrders.length;
        const cancelledBillsCount = cancelledOrders.length;
        const cancelledRevenue = cancelledOrders.reduce((sum, o) => sum + getOrderGrandTotal(o), 0);

        // Update Stat Cards across ALL matching elements
        document.querySelectorAll("#stat-total-revenue").forEach(el => el.textContent = `฿${totalRevenue.toLocaleString(undefined, {minimumFractionDigits: 2})}`);
        document.querySelectorAll("#stat-cash-revenue").forEach(el => el.textContent = `฿${cashRevenue.toLocaleString(undefined, {minimumFractionDigits: 2})}`);
        document.querySelectorAll("#stat-promptpay-revenue").forEach(el => el.textContent = `฿${promptPayRevenue.toLocaleString(undefined, {minimumFractionDigits: 2})}`);

        document.querySelectorAll("#stat-total-bills").forEach(el => el.textContent = `${totalBillsCount} บิล`);
        document.querySelectorAll("#stat-paid-bills").forEach(el => el.textContent = `${paidBillsCount} บิล`);
        document.querySelectorAll("#stat-cancelled-bills").forEach(el => el.textContent = `${cancelledBillsCount} บิล`);
        document.querySelectorAll("#stat-cancelled-revenue").forEach(el => el.textContent = `฿${cancelledRevenue.toLocaleString(undefined, {minimumFractionDigits: 2})}`);

        // Render Dynamic Payment Method Cards for methods other than cash & promptpay across ALL containers
        document.querySelectorAll("#history-dynamic-pay-cards").forEach(dynamicContainer => {
            dynamicContainer.innerHTML = "";
            const otherMethodsMap = {};

            completedOrders.forEach(o => {
                const method = o.payment?.method || o.paymentMethod || "other";
                if (method !== "cash" && method !== "promptpay") {
                    if (!otherMethodsMap[method]) {
                        otherMethodsMap[method] = 0;
                    }
                    otherMethodsMap[method] += getOrderGrandTotal(o);
                }
            });

            const methodLabels = {
                card: { title: "ยอดบิลบัตรเครดิต", icon: "credit-card", color: "primary" },
                lineman: { title: "ยอดบิล Line Man", icon: "shopping-bag", color: "info" },
                gov: { title: "ยอดบิลโครงการรัฐ", icon: "landmark", color: "success" }
            };

            Object.keys(otherMethodsMap).forEach(methodKey => {
                const amount = otherMethodsMap[methodKey];
                if (amount > 0) {
                    const info = methodLabels[methodKey] || {
                        title: `ยอดบิล (${methodKey})`,
                        icon: "wallet",
                        color: "primary"
                    };

                    const cardEl = document.createElement("div");
                    cardEl.className = `stat-card border-left-${info.color}`;
                    cardEl.innerHTML = `
                        <div class="stat-icon icon-${info.color}"><i data-lucide="${info.icon}"></i></div>
                        <div class="stat-details">
                            <span class="stat-title">${info.title}</span>
                            <h3>฿${amount.toLocaleString(undefined, {minimumFractionDigits: 2})}</h3>
                        </div>
                    `;
                    dynamicContainer.appendChild(cardEl);
                }
            });
        });

        // Update Bulk Selection Mode UI Controls across all views
        document.querySelectorAll(".btn-toggle-select-orders").forEach(btn => {
            if (isHistoryBulkSelectMode) {
                btn.className = "btn btn-warning btn-sm btn-toggle-select-orders";
                btn.innerHTML = `<i data-lucide="x"></i> <span>ยกเลิกโหมดเลือก</span>`;
            } else {
                btn.className = "btn btn-outline-primary btn-sm btn-toggle-select-orders";
                btn.innerHTML = `<i data-lucide="check-square"></i> <span>เลือกรายการ</span>`;
            }
        });

        document.querySelectorAll(".bulk-history-actions").forEach(bar => {
            bar.classList.toggle("hidden", !isHistoryBulkSelectMode);
        });

        const selectedCount = selectedOrderIds.size;
        document.querySelectorAll(".selected-orders-count-badge").forEach(badge => {
            badge.textContent = `เลือกอยู่ ${selectedCount} บิล`;
        });

        document.querySelectorAll(".btn-delete-selected-orders").forEach(btn => {
            btn.disabled = (selectedCount === 0);
            btn.innerHTML = `<i data-lucide="trash-2"></i> <span>ลบบิลที่เลือก (${selectedCount})</span>`;
        });

        // Filter for table view with search query
        const tableOrders = filteredOrders.filter(order => {
            if (!searchQuery) return true;
            const idStr = String(order.id || "").toLowerCase();
            const payStr = String(order.payment?.method || order.paymentMethod || "").toLowerCase();
            return idStr.includes(searchQuery) || payStr.includes(searchQuery);
        });

        // Update Table Headers across all views
        const isAllVisibleSelected = tableOrders.length > 0 && tableOrders.every(o => selectedOrderIds.has(o.id));
        document.querySelectorAll("#history-orders-thead").forEach(thead => {
            if (isHistoryBulkSelectMode) {
                thead.innerHTML = `
                    <tr>
                        <th style="width: 44px; text-align: center;">
                            <input type="checkbox" class="chk-select-all-orders" ${isAllVisibleSelected ? 'checked' : ''} style="transform: scale(1.25); cursor: pointer;" title="เลือก / ยกเลิกทั้งหมดในตาราง">
                        </th>
                        <th>เลขที่บิล</th>
                        <th>วันที่ / เวลา</th>
                        <th>ประเภท</th>
                        <th>ชำระด้วย</th>
                        <th>ยอดสุทธิ</th>
                        <th>สถานะ</th>
                        <th class="text-right">จัดการ</th>
                    </tr>
                `;
                thead.querySelector(".chk-select-all-orders")?.addEventListener("change", (e) => {
                    const isChecked = e.target.checked;
                    tableOrders.forEach(o => {
                        if (isChecked) selectedOrderIds.add(o.id);
                        else selectedOrderIds.delete(o.id);
                    });
                    renderHistoryView();
                });
            } else {
                thead.innerHTML = `
                    <tr>
                        <th>เลขที่บิล</th>
                        <th>วันที่ / เวลา</th>
                        <th>ประเภท</th>
                        <th>ชำระด้วย</th>
                        <th>ยอดสุทธิ</th>
                        <th>สถานะ</th>
                        <th class="text-right">จัดการ</th>
                    </tr>
                `;
            }
        });

        // Render Table into ALL table bodies across all views!
        tableBodies.forEach(tableBody => {
            tableBody.innerHTML = "";

            if (tableOrders.length === 0) {
                const totalInStore = store.orders ? store.orders.length : 0;
                const currentLabel = document.getElementById("history-date-range-label")?.textContent || document.getElementById("date-range-display-text")?.textContent || "";
                const colspan = isHistoryBulkSelectMode ? 8 : 7;
                tableBody.innerHTML = `
                    <tr>
                        <td colspan="${colspan}" class="text-center py-4 text-muted">
                            <div style="font-size: 0.95rem; margin-bottom: 0.35rem;">
                                <i data-lucide="info" style="width: 16px; height: 16px; display: inline-block; vertical-align: middle; margin-right: 4px;"></i>
                                <span>ไม่พบข้อมูลบิลในช่วงเวลาที่เลือก (${currentLabel})</span>
                            </div>
                            ${totalInStore > 0 ? `
                                <div style="margin-top: 0.4rem;">
                                    <button type="button" class="btn-quick-show-all-orders btn btn-outline-primary btn-sm" style="display: inline-flex; align-items: center; gap: 0.35rem;">
                                        <i data-lucide="calendar"></i> <span>แสดงประวัติการขายทั้งหมดในระบบ (${totalInStore} บิล)</span>
                                    </button>
                                </div>
                            ` : `
                                <div style="font-size: 0.85rem; color: var(--text-muted); margin-top: 0.25rem;">
                                    ยังไม่มีประวัติการขายในระบบ สามารถทดลองสร้างบิลและชำระเงินที่หน้าแรก (หน้าขาย POS) ได้เลยครับ
                                </div>
                            `}
                        </td>
                    </tr>
                `;

                tableBody.querySelectorAll(".btn-quick-show-all-orders").forEach(btn => {
                    btn.addEventListener("click", () => {
                        const range = getPresetDateRange("all");
                        historyDateRange.startDate = range.startDate;
                        historyDateRange.endDate = range.endDate;
                        historyDateRange.preset = "all";
                        updateHistoryDateRangeLabel();
                        renderHistoryView();
                    });
                });
                return;
            }

            tableOrders.forEach(order => {
                try {
                    const formattedDate = formatOrderDate(order.timestamp);
                    const isCancelled = order.status === "cancelled";
                    const grandTotal = getOrderGrandTotal(order);
                    const payMethodKey = order.payment?.method || order.paymentMethod || "cash";
                    const isSelected = selectedOrderIds.has(order.id);

                    const payMethodLabel = {
                        cash: "💵 เงินสด",
                        promptpay: "📱 PromptPay",
                        card: "💳 บัตรเครดิต",
                        lineman: "🛵 Line Man",
                        gov: "🏛️ โครงการรัฐ"
                    }[payMethodKey] || payMethodKey || "-";

                    const tr = document.createElement("tr");
                    if (isCancelled) tr.style.opacity = "0.7";
                    if (isSelected) tr.style.backgroundColor = "var(--primary-light, rgba(79, 70, 229, 0.08))";
                    tr.style.cursor = "pointer";

                    const checkboxTd = isHistoryBulkSelectMode ? `
                        <td style="text-align: center;" onclick="event.stopPropagation();">
                            <input type="checkbox" class="chk-select-order" data-id="${order.id}" ${isSelected ? 'checked' : ''} style="transform: scale(1.25); cursor: pointer;">
                        </td>
                    ` : '';

                    tr.innerHTML = `
                        ${checkboxTd}
                        <td>
                            <button class="btn-link-order btn-open-edit-bill" style="display: inline-flex; align-items: center; gap: 0.35rem; color: var(--primary); font-weight: 700; cursor: pointer; border: none; background: transparent; padding: 0;" title="คลิกเพื่อดู / แก้ไขรายการในบิลนี้">
                                <i data-lucide="edit-3" style="width:15px; height:15px;"></i>
                                <span>${order.id || "-"}</span>
                            </button>
                        </td>
                        <td>${formattedDate}</td>
                        <td><span class="badge ${order.orderType === 'dine-in' ? 'badge-primary' : 'badge-warning'}">${order.orderType === 'dine-in' ? 'ทานที่ร้าน' : 'กลับบ้าน'}</span></td>
                        <td>${payMethodLabel}</td>
                        <td><strong class="${isCancelled ? 'text-decoration-line-through text-muted' : ''}">฿${grandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}</strong></td>
                        <td>
                            <span class="badge ${isCancelled ? 'badge-danger' : 'badge-success'}">
                                ${isCancelled ? '❌ ยกเลิกแล้ว' : '✅ ชำระแล้ว'}
                            </span>
                        </td>
                        <td class="text-right">
                            <div style="display: flex; gap: 0.4rem; justify-content: flex-end; align-items: center;">
                                <div class="print-dropdown-wrapper" style="position: relative; display: inline-block;">
                                    <button class="icon-btn-sm btn-print-trigger" title="พิมพ์สลิป / ใบออเดอร์">
                                        <i data-lucide="printer"></i>
                                    </button>
                                    <div class="print-dropdown-menu hidden" style="position: absolute; right: 0; top: calc(100% + 4px); min-width: 165px; background: var(--bg-surface); border: 1px solid var(--border-color); border-radius: var(--radius-md); box-shadow: var(--shadow-lg); z-index: 200; padding: 0.35rem; text-align: left;">
                                        <button class="dropdown-item btn-print-receipt-opt" style="font-size: 0.85rem; padding: 0.45rem 0.65rem; border-radius: var(--radius-sm);">
                                            <i data-lucide="printer" style="width:16px; height:16px;"></i> <span>ปริ้นใบเสร็จ</span>
                                        </button>
                                        <button class="dropdown-item btn-print-order-opt" style="font-size: 0.85rem; padding: 0.45rem 0.65rem; border-radius: var(--radius-sm);">
                                            <i data-lucide="file-text" style="width:16px; height:16px;"></i> <span>ปริ้นใบออเดอร์</span>
                                        </button>
                                    </div>
                                </div>
                                <button class="icon-btn-sm btn-warning btn-history-log" data-id="${order.id}" title="ประวัติแก้ไขบิล">
                                    <i data-lucide="history"></i>
                                </button>
                                ${!isCancelled ? `
                                    <button class="icon-btn-sm btn-danger btn-cancel-order-direct" data-id="${order.id}" title="ยกเลิกบิล">
                                        <i data-lucide="trash-2"></i>
                                    </button>
                                ` : ''}
                            </div>
                        </td>
                    `;

                    if (isHistoryBulkSelectMode) {
                        const chk = tr.querySelector(".chk-select-order");
                        if (chk) {
                            chk.addEventListener("change", (e) => {
                                e.stopPropagation();
                                if (e.target.checked) selectedOrderIds.add(order.id);
                                else selectedOrderIds.delete(order.id);
                                renderHistoryView();
                            });
                        }

                        tr.addEventListener("click", (e) => {
                            if (e.target.closest(".print-dropdown-wrapper") || e.target.closest(".btn-history-log") || e.target.closest(".btn-cancel-order-direct") || e.target.closest("button")) {
                                return;
                            }
                            if (selectedOrderIds.has(order.id)) {
                                selectedOrderIds.delete(order.id);
                            } else {
                                selectedOrderIds.add(order.id);
                            }
                            renderHistoryView();
                        });
                    } else {
                        tr.addEventListener("click", (e) => {
                            if (e.target.closest(".print-dropdown-wrapper") || e.target.closest(".btn-history-log") || e.target.closest(".btn-cancel-order-direct") || e.target.closest("button")) {
                                return;
                            }
                            openEditCancelBillModal(order);
                        });
                    }

                    // Toggle Print Dropdown with Fixed Floating Position
                    const printTriggerBtn = tr.querySelector(".btn-print-trigger");
                    const printMenu = tr.querySelector(".print-dropdown-menu");

                    if (printTriggerBtn && printMenu) {
                        printTriggerBtn.addEventListener("click", (e) => {
                            e.stopPropagation();

                            const isCurrentlyHidden = printMenu.classList.contains("hidden");

                            document.querySelectorAll(".print-dropdown-menu").forEach(m => {
                                m.classList.add("hidden");
                            });

                            if (isCurrentlyHidden) {
                                printMenu.classList.remove("hidden");

                                const rect = printTriggerBtn.getBoundingClientRect();
                                const menuWidth = 150;

                                printMenu.style.position = "fixed";
                                printMenu.style.zIndex = "999999";
                                printMenu.style.width = "150px";
                                printMenu.style.left = `${Math.max(10, rect.right - menuWidth)}px`;

                                if (rect.bottom + 95 > window.innerHeight) {
                                    printMenu.style.top = "auto";
                                    printMenu.style.bottom = `${window.innerHeight - rect.top + 4}px`;
                                } else {
                                    printMenu.style.bottom = "auto";
                                    printMenu.style.top = `${rect.bottom + 4}px`;
                                }
                            }
                        });

                        tr.querySelector(".btn-print-receipt-opt")?.addEventListener("click", (e) => {
                            e.stopPropagation();
                            printMenu.classList.add("hidden");
                            openReceiptModal(order, "receipt");
                        });

                        tr.querySelector(".btn-print-order-opt")?.addEventListener("click", (e) => {
                            e.stopPropagation();
                            printMenu.classList.add("hidden");
                            openReceiptModal(order, "order");
                        });
                    }

                    tr.querySelector(".btn-history-log")?.addEventListener("click", (e) => {
                        e.stopPropagation();
                        openBillHistoryLogModal(order);
                    });

                    tr.querySelector(".btn-cancel-order-direct")?.addEventListener("click", (e) => {
                        e.stopPropagation();
                        if (confirm(`คุณต้องการยกเลิกบิล ${order.id} ใช่หรือไม่?\n(รายการสินค้าทั้งหมดในบิลจะถูกคืนกลับเข้าสต็อกให้อัตโนมัติ)`)) {
                            if (store.cancelOrder(order.id, "ยกเลิกบิลจากตารางประวัติการขาย")) {
                                if (window.posGoogleSync && window.posGoogleSync.isConfigured()) {
                                    window.posGoogleSync.syncReplaceAllOrders(store.orders).catch(err => console.warn("Auto sync cancelled order to Google failed:", err));
                                }
                                if (window.showToast) window.showToast(`ยกเลิกบิล ${order.id} เรียบร้อยแล้ว`, "warning");
                                renderHistoryView();
                            }
                        }
                    });

                    tableBody.appendChild(tr);
                } catch (rowErr) {
                    console.error("Error rendering order row in table:", rowErr, order);
                }
            });
        });

        refreshIcons();
    }

    // Bulk Selection Controllers
    document.querySelectorAll(".btn-toggle-select-orders").forEach(btn => {
        btn.addEventListener("click", () => {
            isHistoryBulkSelectMode = !isHistoryBulkSelectMode;
            if (!isHistoryBulkSelectMode) {
                selectedOrderIds.clear();
            }
            renderHistoryView();
        });
    });

    document.querySelectorAll(".btn-select-all-visible").forEach(btn => {
        btn.addEventListener("click", () => {
            const startTime = historyDateRange.startDate ? historyDateRange.startDate.getTime() : 0;
            const endTime = historyDateRange.endDate ? historyDateRange.endDate.getTime() : Date.now();
            const currentOrders = (store.orders || []).filter(order => {
                const orderDate = parseOrderTimestamp(order.timestamp);
                const t = orderDate.getTime();
                if (isNaN(t)) return true;
                return t >= startTime && t <= endTime;
            });

            const isAllSelected = currentOrders.length > 0 && currentOrders.every(o => selectedOrderIds.has(o.id));
            if (isAllSelected) {
                currentOrders.forEach(o => selectedOrderIds.delete(o.id));
            } else {
                currentOrders.forEach(o => selectedOrderIds.add(o.id));
            }
            renderHistoryView();
        });
    });

    document.querySelectorAll(".btn-delete-selected-orders").forEach(btn => {
        btn.addEventListener("click", () => {
            if (selectedOrderIds.size === 0) {
                if (window.showToast) window.showToast("กรุณาเลือกรายการบิลที่ต้องการลบอย่างน้อย 1 บิล", "warning");
                return;
            }

            const count = selectedOrderIds.size;
            const confirmMsg = `คุณต้องการลบ / ยกเลิกบิลที่เลือกจำนวน ${count} บิล ใช่หรือไม่?\n\n(รายการสินค้าทั้งหมดในบิลจะถูกคืนสต็อกให้อัตโนมัติ)`;

            if (confirm(confirmMsg)) {
                let deletedCount = 0;
                const orderIds = Array.from(selectedOrderIds);

                orderIds.forEach(orderId => {
                    if (store.deleteOrder(orderId)) {
                        deletedCount++;
                    }
                });

                selectedOrderIds.clear();
                isHistoryBulkSelectMode = false;

                if (window.showToast) {
                    window.showToast(`ลบบิลจำนวน ${deletedCount} บิล เรียบร้อยแล้ว`, "success");
                }
                renderHistoryView();
            }
        });
    });

    // Dismiss print dropdowns on clicking outside or scrolling
    document.addEventListener("click", () => {
        document.querySelectorAll(".print-dropdown-menu").forEach(m => m.classList.add("hidden"));
    });

    document.addEventListener("scroll", () => {
        document.querySelectorAll(".print-dropdown-menu").forEach(m => m.classList.add("hidden"));
    }, true);

    // ----------------------------------------------------------------------
    // BILL EDIT, CANCELLATION & AUDIT LOG CONTROLLERS
    // ----------------------------------------------------------------------
    let editingOrder = null;
    let draftItems = [];
    let activeEditingItemIndex = -1;

    const modalEditBill = document.getElementById("modal-edit-cancel-bill");
    const modalSelectProductToBill = document.getElementById("modal-select-product-to-bill");
    const modalEditItemQty = document.getElementById("modal-edit-bill-item-qty");
    const modalBillEditHistory = document.getElementById("modal-bill-edit-history");
    const modalEditPaymentMethod = document.getElementById("modal-edit-payment-method");

    let draftPaymentMethod = "cash";
    let tempSelectedPaymentMethod = "cash";

    function getPaymentMethodInfo(methodId) {
        const map = {
            cash: { name: "เงินสด (Cash)", icon: "💵" },
            promptpay: { name: "สแกน PromptPay", icon: "📱" },
            card: { name: "บัตรเครดิต / EDC", icon: "💳" },
            lineman: { name: "Line Man", icon: "🛵" },
            gov: { name: "โครงการรัฐ", icon: "🏛️" }
        };
        if (map[methodId]) return map[methodId];
        const custom = store.shopInfo?.paymentMethods?.find(pm => pm.id === methodId);
        if (custom) return { name: custom.name, icon: "💳" };
        return { name: methodId || "เงินสด", icon: "💵" };
    }

    function updatePaymentMethodDisplay() {
        const info = getPaymentMethodInfo(draftPaymentMethod);
        const displayEl = document.getElementById("edit-bill-current-payment-display");
        if (displayEl) {
            displayEl.innerHTML = `${info.icon} ${info.name}`;
        }
    }

    function openEditCancelBillModal(order) {
        if (!order) return;
        editingOrder = order;

        const titleEl = document.getElementById("edit-bill-title");
        const dateEl = document.getElementById("edit-bill-date-subtitle");

        if (titleEl) titleEl.innerHTML = `<i data-lucide="edit-3"></i> บิลที่ : <strong>${order.id}</strong>`;
        if (dateEl) {
            const d = new Date(order.timestamp);
            dateEl.textContent = `วันที่: ${d.toLocaleDateString("th-TH")} ${d.toLocaleTimeString("th-TH", {hour:'2-digit', minute:'2-digit'})}`;
        }

        draftPaymentMethod = order.payment ? order.payment.method : "cash";
        tempSelectedPaymentMethod = draftPaymentMethod;
        updatePaymentMethodDisplay();

        // Deep clone order items for drafting edits
        draftItems = (order.items || []).map(item => ({
            id: item.id,
            sku: item.sku || "",
            name: item.name,
            price: item.price,
            qty: item.qty,
            total: item.price * item.qty,
            originalPrice: item.originalPrice !== undefined ? item.originalPrice : item.price,
            originalQty: item.originalQty !== undefined ? item.originalQty : item.qty,
            isDeleted: !!item.isDeleted,
            isAdded: !!item.isAdded
        }));

        renderDraftBillItems();
        calculateDraftBillTotals();
        refreshIcons();

        if (modalEditBill) modalEditBill.classList.remove("hidden");
    }

    function calculateDraftBillTotals() {
        const activeItems = draftItems.filter(item => !item.isDeleted);
        const subtotal = activeItems.reduce((sum, item) => sum + (item.price * item.qty), 0);

        let discountAmount = 0;
        if (editingOrder && editingOrder.totals && editingOrder.totals.discountAmount > 0 && editingOrder.totals.subtotal > 0) {
            const ratio = subtotal / editingOrder.totals.subtotal;
            discountAmount = Math.round(editingOrder.totals.discountAmount * ratio * 100) / 100;
        }

        const afterDiscount = Math.max(0, subtotal - discountAmount);
        const vatRate = editingOrder && editingOrder.totals ? editingOrder.totals.vatRate : 0;
        const isVatActive = vatRate > 0;
        const vatAmount = isVatActive ? Math.round((afterDiscount * vatRate / 100) * 100) / 100 : 0;
        const grandTotal = Math.round((afterDiscount + vatAmount) * 100) / 100;

        const origTotal = editingOrder && editingOrder.totals ? editingOrder.totals.grandTotal : 0;
        const delta = grandTotal - origTotal;

        // 1. ราคาก่อนแก้ไข
        const origEl = document.getElementById("edit-bill-original-total");
        if (origEl) origEl.textContent = `฿${origTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}`;

        // 2. ยอดที่มีการแก้ไข (Delta)
        const deltaEl = document.getElementById("edit-bill-delta-total");
        if (deltaEl) {
            deltaEl.classList.remove("text-success", "text-danger", "text-muted", "font-weight-bold");
            if (delta > 0) {
                deltaEl.textContent = `+฿${delta.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
                deltaEl.classList.add("text-success", "font-weight-bold");
            } else if (delta < 0) {
                deltaEl.textContent = `-฿${Math.abs(delta).toLocaleString(undefined, {minimumFractionDigits: 2})}`;
                deltaEl.classList.add("text-danger", "font-weight-bold");
            } else {
                deltaEl.textContent = `฿0.00`;
                deltaEl.classList.add("text-muted");
            }
        }

        // 3. ราคาแก้ไข
        const newTotalEl = document.getElementById("edit-bill-new-total");
        if (newTotalEl) newTotalEl.textContent = `฿${subtotal.toLocaleString(undefined, {minimumFractionDigits: 2})}`;

        // 4. ส่วนลด (แสดงเมื่อ > 0)
        const discountRow = document.getElementById("edit-bill-discount-row");
        const discountEl = document.getElementById("edit-bill-discount");
        if (discountRow) {
            if (discountAmount > 0) {
                discountRow.classList.remove("hidden");
                if (discountEl) discountEl.textContent = `-฿${discountAmount.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
            } else {
                discountRow.classList.add("hidden");
            }
        }

        // 5. ภาษี VAT (แสดงเมื่อ > 0)
        const vatRow = document.getElementById("edit-bill-vat-row");
        const vatEl = document.getElementById("edit-bill-vat");
        if (vatRow) {
            if (vatAmount > 0) {
                vatRow.classList.remove("hidden");
                if (vatEl) vatEl.textContent = `฿${vatAmount.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
            } else {
                vatRow.classList.add("hidden");
            }
        }

        // ยอดรวมสุทธิ
        const grandTotalEl = document.getElementById("edit-bill-grandtotal");
        if (grandTotalEl) grandTotalEl.textContent = `฿${grandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}`;

        const headerTotalEl = document.getElementById("edit-bill-total-display");
        if (headerTotalEl) headerTotalEl.textContent = `฿${grandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
    }

    function renderDraftBillItems() {
        const container = document.getElementById("edit-bill-items-list");
        if (!container) return;

        container.innerHTML = "";

        if (draftItems.length === 0) {
            container.innerHTML = `<div class="text-center py-3 text-muted">ไม่มีรายการสินค้าในบิลนี้</div>`;
            return;
        }

        draftItems.forEach((item, index) => {
            const row = document.createElement("div");
            row.className = `edit-bill-item-row ${item.isDeleted ? 'is-deleted' : ''} ${item.isAdded ? 'is-added' : ''}`;

            const origPrice = item.originalPrice !== undefined ? item.originalPrice : item.price;
            const origQty = item.originalQty !== undefined ? item.originalQty : item.qty;
            const origTotal = origPrice * origQty;
            const curTotal = item.price * item.qty;

            let priceDisplayHtml = "";
            let nameDisplayHtml = "";

            if (item.isDeleted) {
                nameDisplayHtml = `<s class="text-danger">${item.name} (x${origQty})</s>`;
                priceDisplayHtml = `<span class="price-deleted-strikethrough">฿${origTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}</span> <i data-lucide="arrow-right" style="width:14px; height:14px;"></i> <span class="text-danger font-weight-bold">฿0.00</span>`;
            } else if (item.isAdded) {
                nameDisplayHtml = `<span class="badge badge-success mb-1">เพิ่มใหม่</span> <strong>${item.name}</strong> <span class="text-muted">x${item.qty}</span>`;
                priceDisplayHtml = `<span class="text-success font-weight-bold">+฿${curTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}</span>`;
            } else {
                nameDisplayHtml = `<strong>${item.name}</strong> <span class="text-muted">x${item.qty}</span>`;
                if (curTotal > origTotal) {
                    priceDisplayHtml = `<s class="price-old-strikethrough">฿${origTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}</s> <i data-lucide="arrow-right" style="width:14px; height:14px;"></i> <span class="price-increased">฿${curTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}</span>`;
                } else if (curTotal < origTotal) {
                    priceDisplayHtml = `<s class="price-old-strikethrough">฿${origTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}</s> <i data-lucide="arrow-right" style="width:14px; height:14px;"></i> <span class="price-decreased">฿${curTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}</span>`;
                } else {
                    priceDisplayHtml = `<span>฿${curTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}</span>`;
                }
            }

            row.innerHTML = `
                <div class="edit-bill-item-info">
                    <div class="edit-bill-item-name">${nameDisplayHtml}</div>
                </div>
                <div style="display: flex; align-items: center; gap: 0.5rem;">
                    <div class="edit-bill-item-pricing" style="margin-right: 0.25rem;">${priceDisplayHtml}</div>
                    ${item.isDeleted ? `
                        <button class="btn btn-secondary btn-sm btn-restore-item" title="คืนรายการนี้" data-index="${index}">
                            <i data-lucide="rotate-ccw"></i> <span>คืน</span>
                        </button>
                    ` : `
                        <button class="btn btn-primary btn-sm btn-edit-item-row" title="แก้ไขจำนวน / ราคา" data-index="${index}">
                            <i data-lucide="edit-3"></i> <span>แก้ไข</span>
                        </button>
                        <button class="btn btn-danger btn-sm btn-del-item" title="ลบรายการนี้" data-index="${index}">
                            <i data-lucide="trash-2"></i>
                        </button>
                    `}
                </div>
            `;

            // Click row (except delete/restore button) to edit qty/price
            row.addEventListener("click", (e) => {
                if (e.target.closest(".btn-del-item") || e.target.closest(".btn-restore-item")) return;
                if (item.isDeleted) return;

                activeEditingItemIndex = index;
                openEditItemQtyModal(item);
            });

            row.querySelector(".btn-edit-item-row")?.addEventListener("click", (e) => {
                e.stopPropagation();
                activeEditingItemIndex = index;
                openEditItemQtyModal(item);
            });

            row.querySelector(".btn-del-item")?.addEventListener("click", (e) => {
                e.stopPropagation();
                if (item.isAdded) {
                    draftItems.splice(index, 1);
                } else {
                    item.isDeleted = true;
                }
                renderDraftBillItems();
                calculateDraftBillTotals();
                refreshIcons();
            });

            row.querySelector(".btn-restore-item")?.addEventListener("click", (e) => {
                e.stopPropagation();
                item.isDeleted = false;
                renderDraftBillItems();
                calculateDraftBillTotals();
                refreshIcons();
            });

            container.appendChild(row);
        });

        refreshIcons();
    }

    let pendingAddProduct = null;

    // Open Sub-modal to Edit Item Quantity & Price
    function openEditItemQtyModal(item) {
        pendingAddProduct = null;
        document.getElementById("edit-item-modal-name").textContent = `แก้ไข: ${item.name}`;
        const qtyInput = document.getElementById("edit-item-qty-input");
        const priceInput = document.getElementById("edit-item-price-input");

        if (qtyInput) qtyInput.value = item.qty;
        if (priceInput) priceInput.value = item.price;

        if (modalEditItemQty) modalEditItemQty.classList.remove("hidden");
    }

    document.getElementById("btn-edit-item-minus")?.addEventListener("click", () => {
        const qtyInput = document.getElementById("edit-item-qty-input");
        if (qtyInput) {
            const v = parseInt(qtyInput.value) || 1;
            if (v > 1) qtyInput.value = v - 1;
        }
    });

    document.getElementById("btn-edit-item-plus")?.addEventListener("click", () => {
        const qtyInput = document.getElementById("edit-item-qty-input");
        if (qtyInput) {
            const v = parseInt(qtyInput.value) || 1;
            qtyInput.value = v + 1;
        }
    });

    document.getElementById("btn-save-item-edit-changes")?.addEventListener("click", () => {
        const qtyInput = document.getElementById("edit-item-qty-input");
        const priceInput = document.getElementById("edit-item-price-input");

        const newQty = parseInt(qtyInput?.value) || 1;
        const newPrice = parseFloat(priceInput?.value) || 0;

        if (pendingAddProduct) {
            draftItems.push({
                id: pendingAddProduct.id,
                sku: pendingAddProduct.sku || "",
                name: pendingAddProduct.name,
                price: Math.max(0, newPrice),
                qty: Math.max(1, newQty),
                total: Math.max(0, newPrice) * Math.max(1, newQty),
                originalPrice: pendingAddProduct.price,
                originalQty: 0,
                isDeleted: false,
                isAdded: true
            });

            if (modalEditItemQty) modalEditItemQty.classList.add("hidden");
            if (modalSelectProductToBill) modalSelectProductToBill.classList.add("hidden");
            renderDraftBillItems();
            calculateDraftBillTotals();
            if (window.showToast) window.showToast(`เพิ่ม "${pendingAddProduct.name}" (x${Math.max(1, newQty)}) เข้าในบิลเรียบร้อย`, "success");
            pendingAddProduct = null;
            return;
        }

        if (activeEditingItemIndex >= 0 && activeEditingItemIndex < draftItems.length) {
            draftItems[activeEditingItemIndex].qty = Math.max(1, newQty);
            draftItems[activeEditingItemIndex].price = Math.max(0, newPrice);
            draftItems[activeEditingItemIndex].total = draftItems[activeEditingItemIndex].price * draftItems[activeEditingItemIndex].qty;

            renderDraftBillItems();
            calculateDraftBillTotals();
        }
        if (modalEditItemQty) modalEditItemQty.classList.add("hidden");
    });

    // ----------------------------------------------------------------------
    // ADD PRODUCT TO BILL SELECTION CONTROLLERS (CATEGORY & SEARCH GRID)
    // ----------------------------------------------------------------------
    let addToBillActiveCategory = "cat_all";

    document.getElementById("btn-open-add-item-modal")?.addEventListener("click", () => {
        addToBillActiveCategory = "cat_all";
        const searchInput = document.getElementById("add-to-bill-search");
        if (searchInput) searchInput.value = "";

        renderCategoriesForAddToBill();
        renderProductGridForAdd();
        if (modalSelectProductToBill) modalSelectProductToBill.classList.remove("hidden");
    });

    function renderCategoriesForAddToBill() {
        const container = document.getElementById("add-to-bill-categories-list");
        if (!container) return;

        container.innerHTML = "";

        // All Categories Button
        const allBtn = document.createElement("button");
        allBtn.className = `add-to-bill-cat-btn ${addToBillActiveCategory === "cat_all" ? "active" : ""}`;
        allBtn.innerHTML = `<span>📋 ทั้งหมด</span>`;
        allBtn.addEventListener("click", () => {
            addToBillActiveCategory = "cat_all";
            renderCategoriesForAddToBill();
            renderProductGridForAdd();
        });
        container.appendChild(allBtn);

        // Store Categories (Skip duplicate "cat_all" or "ทั้งหมด" entries)
        const cats = store.categories || [];
        cats.forEach(cat => {
            if (cat.id === "cat_all" || (cat.name && (cat.name.toLowerCase().includes("ทั้งหมด") || cat.name.toLowerCase().includes("grid")))) {
                return;
            }
            const btn = document.createElement("button");
            btn.className = `add-to-bill-cat-btn ${addToBillActiveCategory === cat.id ? "active" : ""}`;
            btn.innerHTML = `<span>${cat.icon || '📦'} ${cat.name}</span>`;
            btn.addEventListener("click", () => {
                addToBillActiveCategory = cat.id;
                renderCategoriesForAddToBill();
                renderProductGridForAdd();
            });
            container.appendChild(btn);
        });
    }

    function renderProductGridForAdd() {
        const grid = document.getElementById("add-to-bill-products-grid");
        const searchInput = document.getElementById("add-to-bill-search");
        if (!grid) return;

        const q = searchInput ? searchInput.value.trim().toLowerCase() : "";
        grid.innerHTML = "";

        const availableProducts = store.products.filter(p => {
            const matchCat = (addToBillActiveCategory === "cat_all") || (p.category === addToBillActiveCategory);
            const matchQuery = !q || p.name.toLowerCase().includes(q) || (p.sku || "").toLowerCase().includes(q);
            return matchCat && matchQuery;
        });

        if (availableProducts.length === 0) {
            grid.innerHTML = `<div class="text-center py-5 text-muted col-span-full" style="grid-column: 1 / -1;">ไม่พบรายการสินค้าในหมวดหมู่นี้</div>`;
            return;
        }

        availableProducts.forEach(prod => {
            const isUnlimited = Boolean(prod.unlimitedStock) || prod.trackStock === false;
            const card = document.createElement("div");
            card.className = `product-card ${isUnlimited ? '' : (prod.stock <= 0 ? 'out-of-stock' : (prod.stock <= 5 ? 'low-stock' : ''))}`;
            card.style.cursor = "pointer";
            const mediaHtml = prod.image
                ? `<div class="card-image-wrap"><img class="product-card-img" src="${prod.image}" alt="${prod.name}" loading="lazy"></div>`
                : `<div class="card-image-wrap"><div class="card-image-placeholder"><i data-lucide="image"></i></div></div>`;
            card.innerHTML = `
                ${mediaHtml}
                <div class="product-title">${prod.name}</div>
                <div class="product-meta">
                    <span class="price">฿${Number(prod.price || 0).toLocaleString()}</span>
                    <span class="stock-badge">${isUnlimited ? '∞ ไม่จำกัด' : (prod.stock <= 0 ? 'หมด' : `เหลือ ${prod.stock}`)}</span>
                </div>
            `;

            card.addEventListener("click", () => {
                pendingAddProduct = prod;
                activeEditingItemIndex = -1;

                document.getElementById("edit-item-modal-name").textContent = `เลือกตัวเลือก: ${prod.name}`;
                const qtyInput = document.getElementById("edit-item-qty-input");
                const priceInput = document.getElementById("edit-item-price-input");

                if (qtyInput) qtyInput.value = 1;
                if (priceInput) priceInput.value = prod.price;

                if (modalEditItemQty) modalEditItemQty.classList.remove("hidden");
            });

            grid.appendChild(card);
        });

        refreshIcons();
    }

    document.getElementById("add-to-bill-search")?.addEventListener("input", () => {
        renderProductGridForAdd();
    });

    // ----------------------------------------------------------------------
    // EDIT PAYMENT METHOD CONTROLLERS
    // ----------------------------------------------------------------------
    document.getElementById("btn-open-edit-payment-modal")?.addEventListener("click", () => {
        tempSelectedPaymentMethod = draftPaymentMethod;
        renderEditPaymentMethodsList();
        if (modalEditPaymentMethod) modalEditPaymentMethod.classList.remove("hidden");
    });

    function renderEditPaymentMethodsList() {
        const container = document.getElementById("edit-payment-methods-list");
        if (!container) return;

        container.innerHTML = "";

        const defaultMethods = [
            { id: "cash", name: "เงินสด (Cash)", icon: "💵" },
            { id: "promptpay", name: "สแกน PromptPay", icon: "📱" },
            { id: "card", name: "บัตรเครดิต / EDC", icon: "💳" },
            { id: "lineman", name: "Line Man", icon: "🛵" },
            { id: "gov", name: "โครงการรัฐ", icon: "🏛️" }
        ];

        const allMethodsMap = new Map();
        defaultMethods.forEach(m => allMethodsMap.set(m.id, m));

        if (store.shopInfo && Array.isArray(store.shopInfo.paymentMethods)) {
            store.shopInfo.paymentMethods.forEach(pm => {
                if (pm.enabled !== false) {
                    if (!allMethodsMap.has(pm.id)) {
                        allMethodsMap.set(pm.id, { id: pm.id, name: pm.name, icon: "💳" });
                    }
                }
            });
        }

        allMethodsMap.forEach(method => {
            const btn = document.createElement("button");
            btn.className = `add-to-bill-cat-btn ${tempSelectedPaymentMethod === method.id ? 'active' : ''}`;
            btn.style.width = "100%";
            btn.style.padding = "0.75rem 1rem";
            btn.style.display = "flex";
            btn.style.justifyContent = "space-between";
            btn.style.alignItems = "center";
            btn.innerHTML = `
                <span>${method.icon} ${method.name}</span>
                ${tempSelectedPaymentMethod === method.id ? '<span style="font-weight: 700;">✓</span>' : ''}
            `;

            btn.addEventListener("click", () => {
                tempSelectedPaymentMethod = method.id;
                renderEditPaymentMethodsList();
            });

            container.appendChild(btn);
        });
    }

    document.getElementById("btn-confirm-payment-method-change")?.addEventListener("click", () => {
        draftPaymentMethod = tempSelectedPaymentMethod;
        updatePaymentMethodDisplay();
        if (modalEditPaymentMethod) modalEditPaymentMethod.classList.add("hidden");
        const info = getPaymentMethodInfo(draftPaymentMethod);
        if (window.showToast) window.showToast(`เปลี่ยนวิธีชำระเงินเป็น "${info.name}" เรียบร้อย`, "success");
    });

    // Save Bill Edits
    document.getElementById("btn-save-bill-edits")?.addEventListener("click", () => {
        if (!editingOrder) return;

        if (store.updateOrderItems(editingOrder.id, draftItems, "แก้ไขรายการและวิธีชำระเงินในบิลเรียบร้อย", "edit", draftPaymentMethod)) {
            const updatedOrder = store.orders.find(o => o.id === editingOrder.id);
            if (updatedOrder && window.posGoogleSync && window.posGoogleSync.isConfigured()) {
                window.posGoogleSync.syncOrder(updatedOrder);
            }
            if (modalEditBill) modalEditBill.classList.add("hidden");
            if (window.showToast) window.showToast(`บันทึกการแก้ไขบิล ${editingOrder.id} เรียบร้อยแล้ว`, "success");
            renderHistoryView();
        }
    });

    // Bill Edit History Log Modal
    function openBillHistoryLogModal(order) {
        if (!order) return;
        const titleEl = document.getElementById("bill-history-log-title");
        const container = document.getElementById("bill-history-logs-container");
        if (titleEl) titleEl.textContent = `ประวัติการแก้ไขบิล : ${order.id}`;
        if (!container) return;

        container.innerHTML = "";

        const logs = order.editHistory || [];

        if (logs.length === 0) {
            container.innerHTML = `<div class="text-center py-4 text-muted">ยังไม่มีประวัติการแก้ไขบิลนี้</div>`;
        } else {
            let runningPaymentMethod = order.payment ? order.payment.method : "cash";

            // Find initial payment method from first log if available
            if (logs[0] && logs[0].newPaymentMethod) {
                runningPaymentMethod = logs[0].newPaymentMethod;
            }

            logs.forEach((log, index) => {
                const dateObj = new Date(log.timestamp);
                const timeStr = dateObj.toLocaleDateString("th-TH") + " " + dateObj.toLocaleTimeString("th-TH", {hour:'2-digit', minute:'2-digit'});

                const itemDiv = document.createElement("div");
                const actionClass = log.actionType === "cancel" ? "action-cancel" : (log.actionType === "create" ? "action-create" : "action-edit");
                itemDiv.className = `timeline-item ${actionClass}`;

                let actionTitleText = "📝 แก้ไขรายการบิล";
                if (log.actionType === "create") actionTitleText = "✅ สร้างบิลชำระเงิน";
                if (log.actionType === "cancel") actionTitleText = "❌ ยกเลิกบิลทั้งใบ";

                // Determine payment method diff
                let oldMethod = log.oldPaymentMethod || (index > 0 ? (logs[index - 1].newPaymentMethod || runningPaymentMethod) : runningPaymentMethod);
                let newMethod = log.newPaymentMethod || oldMethod;

                // Update running payment method for future logs
                if (log.newPaymentMethod) {
                    runningPaymentMethod = log.newPaymentMethod;
                }

                let paymentDiffHtml = "";
                if (oldMethod && newMethod && oldMethod !== newMethod) {
                    const oldInfo = getPaymentMethodInfo(oldMethod);
                    const newInfo = getPaymentMethodInfo(newMethod);
                    paymentDiffHtml = `
                        <div class="mb-2 p-2 rounded bg-primary-light" style="font-size: 0.88rem; border-left: 3px solid var(--primary);">
                            <strong>💳 เปลี่ยนวิธีการชำระเงิน:</strong> 
                            <s class="text-muted" style="margin-right: 0.35rem;">${oldInfo.icon} ${oldInfo.name}</s> → 
                            <strong class="text-primary" style="margin-left: 0.35rem;">${newInfo.icon} ${newInfo.name}</strong>
                        </div>
                    `;
                } else {
                    const currentInfo = getPaymentMethodInfo(newMethod || runningPaymentMethod);
                    paymentDiffHtml = `
                        <div style="margin-bottom: 0.25rem; font-size: 0.88rem;">
                            <strong>วิธีการชำระเงิน:</strong> ${currentInfo.icon} ${currentInfo.name}
                        </div>
                    `;
                }

                // Grand Total Diff
                let totalDiffHtml = "";
                if (log.oldGrandTotal !== undefined && log.newGrandTotal !== undefined) {
                    if (log.oldGrandTotal !== log.newGrandTotal) {
                        totalDiffHtml = `
                            <div style="margin-bottom: 0.25rem; font-size: 0.88rem;">
                                <strong>ยอดเงินสุทธิ:</strong> 
                                <s class="text-muted" style="margin-right: 0.3rem;">฿${log.oldGrandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}</s> → 
                                <strong class="text-primary" style="margin-left: 0.3rem;">฿${log.newGrandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}</strong>
                            </div>
                        `;
                    } else {
                        totalDiffHtml = `
                            <div style="margin-bottom: 0.25rem; font-size: 0.88rem;">
                                <strong>ยอดเงินสุทธิ:</strong> ฿${log.newGrandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}
                            </div>
                        `;
                    }
                }

                // Item Changes Diff (Only modified/added/deleted items for edit logs!)
                let changesHtml = "";
                if (log.changes && Array.isArray(log.changes) && log.actionType === "edit") {
                    const modifiedItems = log.changes.filter(c => {
                        const origP = c.originalPrice !== undefined ? c.originalPrice : c.price;
                        const origQ = c.originalQty !== undefined ? c.originalQty : c.qty;
                        return c.isDeleted || c.isAdded || (c.qty !== origQ) || (c.price !== origP);
                    });

                    if (modifiedItems.length > 0) {
                        changesHtml = `<div class="mt-2 text-xs"><strong>การเปลี่ยนแปลงรายการสินค้า:</strong><ul style="padding-left: 1.2rem; margin-top: 0.25rem; display: flex; flex-direction: column; gap: 0.3rem;">`;
                        modifiedItems.forEach(c => {
                            const origP = c.originalPrice !== undefined ? c.originalPrice : c.price;
                            const origQ = c.originalQty !== undefined ? c.originalQty : c.qty;

                            if (c.isDeleted) {
                                changesHtml += `<li style="color: var(--danger);">🗑️ <s>[ลบออก] ${c.name} (x${origQ})</s></li>`;
                            } else if (c.isAdded) {
                                changesHtml += `<li style="color: var(--success); font-weight: 600;">➕ [เพิ่มรายการใหม่] ${c.name} (x${c.qty}) - ฿${(c.price * c.qty).toLocaleString(undefined, {minimumFractionDigits: 2})}</li>`;
                            } else {
                                const qtyDiffStr = c.qty !== origQ ? `<s>x${origQ}</s> → <strong class="text-primary">x${c.qty}</strong>` : `x${c.qty}`;
                                const priceDiffStr = c.price !== origP ? `<s>฿${origP}</s> → <strong class="text-primary">฿${c.price}</strong>` : `฿${c.price}`;
                                changesHtml += `<li class="text-main">✏️ <strong>${c.name}</strong>: ${qtyDiffStr} (ราคาต่อหน่วย: ${priceDiffStr})</li>`;
                            }
                        });
                        changesHtml += `</ul></div>`;
                    }
                }

                itemDiv.innerHTML = `
                    <div class="timeline-header">
                        <span class="timeline-title">${actionTitleText}</span>
                        <span class="timeline-time">${timeStr}</span>
                    </div>
                    <div class="timeline-body">
                        <div style="margin-bottom: 0.35rem;"><strong>หมายเหตุ:</strong> ${log.note || '-'}</div>
                        ${paymentDiffHtml}
                        ${totalDiffHtml}
                        ${changesHtml}
                    </div>
                `;
                container.appendChild(itemDiv);
            });
        }

        refreshIcons();
        if (modalBillEditHistory) modalBillEditHistory.classList.remove("hidden");
    }

    // Realtime Search Input listener
    document.getElementById("history-search-input")?.addEventListener("input", () => {
        renderHistoryView();
    });

    // Export Sales History as CSV
    document.querySelectorAll("#btn-export-sales").forEach(btn => {
        btn.addEventListener("click", () => {
        const startTime = historyDateRange.startDate.getTime();
        const endTime = historyDateRange.endDate.getTime();
        const filteredOrders = store.orders.filter(order => {
            const t = new Date(order.timestamp).getTime();
            return t >= startTime && t <= endTime;
        });

        if (filteredOrders.length === 0) {
            alert("ยังไม่มีข้อมูลยอดขายที่จะส่งออกในช่วงเวลาที่เลือก");
            return;
        }

        let csvContent = "\uFEFF"; // UTF-8 BOM for Excel Thai compatibility
        csvContent += "เลขออเดอร์,วันที่-เวลา,ประเภท,จำนวนรายการ,ยอดรวม,ส่วนลด,ยอดสุทธิ,วิธีการชำระ,สถานะ,รายการสินค้า\n";

        const orderTypeMap = { "dine-in": "ทานที่ร้าน", "takeaway": "สั่งกลับบ้าน", "delivery": "เดลิเวอรี" };
        const payMethodMap = {
            cash: "เงินสด", promptpay: "โอนเงิน (PromptPay)", card: "บัตรเครดิต",
            lineman: "Lineman", grab: "GrabFood", shopeefood: "ShopeeFood",
            robinhood: "Robinhood", half: "โครงการรัฐ", gov: "โครงการรัฐ", transfer: "เงินโอน"
        };

        filteredOrders.forEach(o => {
            const time = new Date(o.timestamp).toLocaleString("th-TH");
            const statusStr = o.status === "cancelled" ? "ยกเลิก" : "ชำระแล้ว";
            const typeStr = orderTypeMap[o.orderType] || o.orderType || "ทานที่ร้าน";
            const payStr = payMethodMap[o.payment?.method] || o.payment?.method || "เงินสด";
            const itemCount = o.totals?.totalItemCount || (o.items || []).reduce((s, i) => s + (i.qty || 1), 0);
            const subtotal = o.totals?.subtotal || (o.items || []).reduce((s, i) => s + ((i.price || 0) * (i.qty || 1)), 0);
            const discount = (o.totals?.discountAmount || 0) + (o.totals?.redeemDiscountAmount || 0);
            const grandTotal = o.totals?.grandTotal || 0;
            const itemsStr = (o.items || []).map(i => `${i.name} x${i.qty || 1}`).join(", ").replace(/"/g, '""');

            csvContent += `"${o.id}","${time}","${typeStr}",${itemCount},${subtotal},${discount},${grandTotal},"${payStr}","${statusStr}","${itemsStr}"\n`;
        });

        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `POS_Sales_Report_${new Date().toISOString().slice(0,10)}.csv`;
        link.click();
        });
    });

    // Sync Sales History to Google Sheets (รายการขาย)
    const handleSyncSalesToGoogle = async (clickedBtn) => {
        if (!window.posGoogleSync || !window.posGoogleSync.isConfigured()) {
            if (window.posGoogleSync) {
                if (window.showToast) window.showToast("กรุณาตั้งค่า / ระบุ Web App URL เพื่อเชื่อมต่อ Google Sheets", "warning");
                window.posGoogleSync.showDestinationModal();
            } else {
                alert("กรุณาตั้งค่า Google Apps Script Web App URL ในเมนู 'ตั้งค่าระบบ' ก่อนทำการซิงค์ข้อมูล");
            }
            return;
        }

        const startTime = historyDateRange.startDate.getTime();
        const endTime = historyDateRange.endDate.getTime();
        const filteredOrders = store.orders.filter(order => {
            const t = new Date(order.timestamp).getTime();
            return t >= startTime && t <= endTime;
        });

        if (filteredOrders.length === 0) {
            const clearSheets = confirm(
                `ไม่พบบิลในช่วงเวลาที่เลือกแล้วในระบบ POS (เนื่องจากบิลถูกลบ/ยกเลิกทั้งหมด)\n\n` +
                `กด [OK / ตกลง] เพื่อลบบิลที่ถูกลบออกจาก Google Sheets (หน้า 'รายการขาย') และอัปเดตให้ตรงกับ POS 100%`
            );
            if (clearSheets) {
                const originalHtml = clickedBtn ? clickedBtn.innerHTML : "";
                if (clickedBtn) {
                    clickedBtn.disabled = true;
                    clickedBtn.innerHTML = `<i data-lucide="loader-2" class="spin"></i> กำลังอัปเดต Google Sheets...`;
                    if (window.lucide) window.lucide.createIcons();
                }
                try {
                    await window.posGoogleSync.syncReplaceAllOrders(store.orders);
                    if (window.showToast) window.showToast("อัปเดตและล้างบิลที่ลบแล้วบน Google Sheets เรียบร้อยแล้ว!", "success");
                    alert("✅ อัปเดตข้อมูลบน Google Sheets (หน้า 'รายการขาย') ให้ตรงกับระบบ POS เรียบร้อยแล้ว!");
                } catch (err) {
                    alert(`❌ เกิดข้อผิดพลาดในการอัปเดต Google Sheets: ${err.message}`);
                } finally {
                    if (clickedBtn) {
                        clickedBtn.disabled = false;
                        clickedBtn.innerHTML = originalHtml;
                        if (window.lucide) window.lucide.createIcons();
                    }
                }
            }
            return;
        }

        const replaceOld = confirm(
            `พบข้อมูลบิลทั้งหมด ${filteredOrders.length} รายการ (ตามช่วงเวลาที่เลือกในตาราง)\n\n` +
            `กด [OK / ตกลง] เพื่อ "แทนที่และอัปเดตข้อมูลบิลทั้งหมดในชีต หน้า รายการขาย" (เพื่อให้ยอดใน Google Sheets ตรงกับตาราง POS 100%)\n\n` +
            `กด [Cancel / ยกเลิก] หากต้องการส่งเฉพาะบิลใหม่ต่อท้ายเดิม`
        );

        const originalHtml = clickedBtn ? clickedBtn.innerHTML : "";
        if (clickedBtn) {
            clickedBtn.disabled = true;
            clickedBtn.innerHTML = `<i data-lucide="loader-2" class="spin"></i> กำลังซิงค์ข้อมูล (${filteredOrders.length} บิล)...`;
            if (window.lucide) window.lucide.createIcons();
        }

        try {
            if (replaceOld) {
                await window.posGoogleSync.syncReplaceAllOrders(filteredOrders);
                if (window.showToast) window.showToast(`ซิงค์ลง Google Sheets (หน้า รายการขาย) ${filteredOrders.length} บิล เรียบร้อยแล้ว!`, "success");
                alert(`✅ แทนที่และซิงค์ข้อมูลรายการขาย ${filteredOrders.length} บิล ลงในหน้า 'รายการขาย' บน Google Sheets สำเร็จ!\n- ข้อมูลตรงกับยอดสุทธิ และวิธีการชำระเงินในตารางประวัติการขาย POS 100%`);
            } else {
                await window.posGoogleSync.syncBatchOrders(filteredOrders);
                if (window.showToast) window.showToast(`ซิงค์ลง Google Sheets (หน้า รายการขาย) ${filteredOrders.length} บิล เรียบร้อยแล้ว!`, "success");
                alert(`✅ ซิงค์ข้อมูลรายการขาย ${filteredOrders.length} บิล ลงในหน้า 'รายการขาย' บน Google Sheets เรียบร้อยแล้ว!`);
            }
        } catch (err) {
            console.error("Sync sales orders to Google failed:", err);
            alert(`❌ เกิดข้อผิดพลาดในการซิงค์ข้อมูล: ${err.message}`);
        } finally {
            if (clickedBtn) {
                clickedBtn.disabled = false;
                clickedBtn.innerHTML = originalHtml;
                if (window.lucide) window.lucide.createIcons();
            }
        }
    };

    document.getElementById("btn-sync-sales-to-google")?.addEventListener("click", (e) => handleSyncSalesToGoogle(e.currentTarget));
    document.getElementById("btn-sync-google-sheet-orders")?.addEventListener("click", (e) => handleSyncSalesToGoogle(e.currentTarget));

    // Repair & Fix Sheet Headers button
    const handleFixGoogleHeaders = async (targetBtn) => {
        if (!window.posGoogleSync || !window.posGoogleSync.isConfigured()) {
            alert("กรุณาตั้งค่า Google Apps Script Web App URL ก่อนดำเนินการ");
            return;
        }
        const btn = targetBtn || document.getElementById("btn-fix-google-headers");
        const originalHtml = btn ? btn.innerHTML : "";
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<i data-lucide="loader-2" class="spin"></i> กำลังอัปเดต...';
            if (window.lucide) window.lucide.createIcons();
        }
        try {
            await window.posGoogleSync.fixSheetHeaders();
            alert("✅ อัปเดตหัวตารางและจัดเรียงคอลัมน์ชีต 'รายการบัญชี' และ 'รายการขาย' บน Google Sheets สำเร็จเรียบร้อยแล้ว!");
        } catch (err) {
            console.error("Fix headers failed:", err);
            alert("❌ อัปเดตหัวตารางไม่สำเร็จ: " + err.message);
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = originalHtml;
                if (window.lucide) window.lucide.createIcons();
            }
        }
    };

    document.getElementById("btn-fix-google-headers")?.addEventListener("click", (e) => handleFixGoogleHeaders(e.currentTarget));
    document.getElementById("btn-fix-google-headers-top")?.addEventListener("click", (e) => handleFixGoogleHeaders(e.currentTarget));

    // Sync All Master Data (Members, Products, Options, Staff, Banks) to Google Sheets
    document.getElementById("btn-sync-all-master-data")?.addEventListener("click", async (e) => {
        if (!window.posGoogleSync || !window.posGoogleSync.isConfigured()) {
            alert("กรุณาตั้งค่า Google Apps Script Web App URL ก่อนดำเนินการ");
            return;
        }
        const btn = e.currentTarget;
        const originalHtml = btn ? btn.innerHTML : "";
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<i data-lucide="loader-2" class="spin"></i> กำลังซิงค์ Master Data...';
            if (window.lucide) window.lucide.createIcons();
        }
        try {
            const res = await window.posGoogleSync.syncAllMasterData(store);
            alert("✅ ซิงค์ฐานข้อมูล Master Data ขึ้น Google Sheets เรียบร้อยแล้ว!\n- สมาชิก & แต้มสะสม\n- เมนูสินค้า & สต็อก\n- ตัวเลือกสินค้า (Toppings)\n- รายชื่อพนักงาน & บัญชีร้าน");
            if (window.showToast) window.showToast("ซิงค์ Master Data ขึ้น Google Sheets สำเร็จ ✅", "success");
            // Refresh Destination Modal status
            if (window.posGoogleSync.showDestinationModal) {
                window.posGoogleSync.showDestinationModal();
            }
        } catch (err) {
            console.error("Sync Master Data failed:", err);
            alert("❌ ซิงค์ Master Data ไม่สำเร็จ: " + err.message);
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = originalHtml;
                if (window.lucide) window.lucide.createIcons();
            }
        }
    });

    // Cleanup Duplicate Orders in Google Sheets
    document.getElementById("btn-cleanup-duplicates")?.addEventListener("click", async () => {
        if (!window.posGoogleSync || !window.posGoogleSync.isConfigured()) {
            alert("กรุณาตั้งค่า Google Apps Script Web App URL ก่อนดำเนินการ");
            return;
        }
        if (!confirm("คุณต้องการให้ระบบตรวจสอบและล้างรายการบิลที่ซ้ำกันบนชีต 'รายการขาย' ใช่หรือไม่?")) {
            return;
        }
        const btn = document.getElementById("btn-cleanup-duplicates");
        const originalHtml = btn ? btn.innerHTML : "";
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<i data-lucide="loader-2" class="spin"></i> กำลังตรวจสอบ...';
            if (window.lucide) window.lucide.createIcons();
        }
        try {
            const allOrders = store.orders || [];
            await window.posGoogleSync.cleanupDuplicates(allOrders);
            alert("✅ ตรวจสอบและลบรายการบิลที่ซ้ำกันบน Google Sheets สำเร็จเรียบร้อยแล้ว!");
            if (window.showToast) window.showToast("ล้างรายการบิลซ้ำบนชีตเรียบร้อย ✅", "success");
        } catch (err) {
            console.error("Cleanup duplicates failed:", err);
            alert("❌ ตรวจสอบรายการซ้ำไม่สำเร็จ: " + err.message);
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = originalHtml;
                if (window.lucide) window.lucide.createIcons();
            }
        }
    });

    // ----------------------------------------------------------------------
    // 7. INVENTORY VIEW CONTROLLER
    // ----------------------------------------------------------------------
    function renderInventoryView() {
        const tableBodies = document.querySelectorAll("#inventory-products-table");
        const catSelect = document.getElementById("prod-category");
        const catFilters = document.querySelectorAll("#inventory-cat-filter");
        if (!tableBodies || tableBodies.length === 0) return;

        // Update Stat Counters in panel header (exclude unlimited / non-tracked items from low/out-of-stock)
        const allProducts = store.products || [];
        const totalCount = allProducts.length;
        const lowStockCount = allProducts.filter(p => !(Boolean(p.unlimitedStock) || p.trackStock === false) && p.stock > 0 && p.stock <= 5).length;
        const outOfStockCount = allProducts.filter(p => !(Boolean(p.unlimitedStock) || p.trackStock === false) && p.stock <= 0).length;

        const statTotalEl = document.getElementById("inv-stat-total");
        const statLowEl = document.getElementById("inv-stat-low");
        const statOutEl = document.getElementById("inv-stat-out");

        if (statTotalEl) statTotalEl.innerHTML = `สินค้าทั้งหมด: <strong>${totalCount}</strong>`;
        if (statLowEl) statLowEl.innerHTML = `สต็อกต่ำ: <strong>${lowStockCount}</strong>`;
        if (statOutEl) statOutEl.innerHTML = `สินค้าหมด: <strong>${outOfStockCount}</strong>`;

        // Update Category dropdown options in Add Product Modal
        if (catSelect) {
            catSelect.innerHTML = store.categories.filter(c => c.id !== "cat_all").map(c => `<option value="${c.id}">${c.name}</option>`).join("");
        }

        // Get current selected value before rebuilding dropdown options
        const firstFilter = document.querySelector("#inventory-cat-filter");
        const currentVal = firstFilter ? firstFilter.value : "cat_all";

        // Update Category Filter dropdowns in Inventory views
        catFilters.forEach(catFilter => {
            catFilter.innerHTML = store.categories.map(c => `<option value="${c.id}">${c.name}</option>`).join("");
            catFilter.value = currentVal;
        });

        // Get filter and search values from active controls
        const selectedCat = firstFilter ? firstFilter.value : "cat_all";
        const firstSearch = document.querySelector("#inventory-search-input");
        const searchKeyword = firstSearch ? firstSearch.value.trim().toLowerCase() : "";

        // Filter products: "cat_all" and "all" both represent ALL products
        let filteredProducts = allProducts;
        if (selectedCat && selectedCat !== "all" && selectedCat !== "cat_all") {
            filteredProducts = filteredProducts.filter(p => p.category === selectedCat);
        }
        if (searchKeyword) {
            filteredProducts = filteredProducts.filter(p => 
                (p.name && p.name.toLowerCase().includes(searchKeyword)) ||
                (p.sku && p.sku.toLowerCase().includes(searchKeyword))
            );
        }

        tableBodies.forEach(tableBody => {
            tableBody.innerHTML = "";

            if (filteredProducts.length === 0) {
                tableBody.innerHTML = `<tr><td colspan="7" class="text-center py-5 text-muted">ไม่พบรายการสินค้าที่ตรงกับเงื่อนไขที่เลือก</td></tr>`;
                return;
            }

            filteredProducts.forEach(p => {
                const catObj = store.categories.find(c => c.id === p.category);
                const catName = catObj ? catObj.name : p.category;
                const lowThreshold = p.lowStockThreshold !== undefined ? Number(p.lowStockThreshold) : 5;
                const isUnlimited = Boolean(p.unlimitedStock);
                const linkedOpts = store.getOptionGroupsForProduct ? store.getOptionGroupsForProduct(p) : [];
                const thumbHtml = p.image
                    ? `<img src="${p.image}" alt="${p.name}" class="prod-table-thumb" loading="lazy">`
                    : `<span class="prod-table-thumb-placeholder"><i data-lucide="image" style="width:18px;height:18px;"></i></span>`;

                const cp = p.channelPrices || {};
                const channelPills = [];
                if (cp.grab > 0) channelPills.push(`<span class="channel-price-pill grab">Grab ฿${Number(cp.grab).toLocaleString()}</span>`);
                if (cp.lineman > 0) channelPills.push(`<span class="channel-price-pill lineman">LM ฿${Number(cp.lineman).toLocaleString()}</span>`);
                const channelHtml = channelPills.length > 0 ? `<div class="channel-price-pills">${channelPills.join("")}</div>` : "";

                const stockColHtml = isUnlimited
                    ? `<span style="white-space: nowrap; color: var(--primary); font-weight: 700;">∞ ไม่จำกัด</span>`
                    : `<span style="white-space: nowrap;"><strong style="font-size: 1rem;">${p.stock}</strong> <span class="text-muted text-xs">ชิ้น</span></span>`;

                const statusPillClass = isUnlimited ? 'badge-success' : (p.stock <= 0 ? 'badge-danger' : (p.stock <= lowThreshold ? 'badge-warning' : 'badge-success'));
                const statusPillText = isUnlimited ? '∞ ชงสด/ไม่จำกัด' : (p.stock <= 0 ? '🚫 สินค้าหมด' : (p.stock <= lowThreshold ? '⚠️ สต็อกต่ำ' : '✅ มีสินค้า'));

                const tr = document.createElement("tr");
                tr.className = "inventory-row-item";
                tr.innerHTML = `
                    <td>
                        <div style="display: flex; align-items: center; gap: 0.65rem;">
                            ${thumbHtml}
                            <div>
                                <strong style="font-size: 0.92rem; color: var(--text-main); display: block; line-height: 1.2;">${p.name}${p.isActive === false ? ' <span class="badge badge-secondary" style="font-size:0.68rem;">ปิดขาย</span>' : ''}</strong>
                                <small class="text-muted text-xs" style="font-size: 0.75rem;">ID: ${p.id}${linkedOpts.length > 0 ? ` • ${linkedOpts.length} กลุ่มตัวเลือก` : ''}</small>
                            </div>
                        </div>
                    </td>
                    <td><code class="sku-badge">${p.sku || '-'}</code></td>
                    <td><span class="category-chip-sm">${catName}</span></td>
                    <td>
                        <strong style="font-size: 0.95rem; color: var(--text-main); white-space: nowrap;">฿${Number(p.price || 0).toLocaleString(undefined, {minimumFractionDigits: 2})}</strong>
                        ${channelHtml}
                    </td>
                    <td><span style="white-space: nowrap; color: var(--text-muted); font-size: 0.88rem;">฿${(p.cost || 0).toLocaleString(undefined, {minimumFractionDigits: 2})}</span></td>
                    <td>${stockColHtml}</td>
                    <td>
                        <span class="inventory-status-pill ${statusPillClass}">
                            ${statusPillText}
                        </span>
                    </td>
                    <td class="text-right">
                        <div class="inventory-actions-group">
                            <button class="btn btn-secondary btn-sm btn-edit-prod" data-id="${p.id}" title="แก้ไขสินค้า"><i data-lucide="edit"></i> แก้ไข</button>
                            <button class="btn btn-outline-primary btn-sm btn-dup-prod" data-id="${p.id}" title="คัดลอกสินค้า"><i data-lucide="copy"></i></button>
                            <button class="btn btn-danger btn-sm btn-del-prod" data-id="${p.id}" title="ลบสินค้า"><i data-lucide="trash-2"></i></button>
                        </div>
                    </td>
                `;

                tr.querySelector(".btn-edit-prod").addEventListener("click", () => openProductModal(p));
                tr.querySelector(".btn-dup-prod").addEventListener("click", () => {
                    const copied = store.duplicateProduct(p.id);
                    if (copied) {
                        renderAllViews();
                        openProductModal(copied);
                        if (window.showToast) window.showToast(`คัดลอกสินค้า "${p.name}" เรียบร้อย — แก้ชื่อและราคาได้เลย`, "success");
                    }
                });
                tr.querySelector(".btn-del-prod").addEventListener("click", () => {
                    if (confirm(`คุณต้องการลบสินค้า "${p.name}" ใช่หรือไม่?`)) {
                        store.deleteProduct(p.id);
                        renderAllViews();
                    }
                });

                tableBody.appendChild(tr);
            });
        });

        refreshIcons();
    }

    // Add / Edit Product Modal (Wide 2-Column + Image Upload + Stock Quick Adjust + Option Groups)
    const productModal = document.getElementById("modal-product");
    const productForm = document.getElementById("form-product");

    function updateProdModalProfitPreview() {
        const price = parseFloat(document.getElementById("prod-price")?.value) || 0;
        const cost = parseFloat(document.getElementById("prod-cost")?.value) || 0;
        const profit = price - cost;
        const margin = price > 0 ? (profit / price) * 100 : 0;

        const profitEl = document.getElementById("prod-profit-baht");
        const marginEl = document.getElementById("prod-profit-margin");
        if (profitEl) {
            profitEl.textContent = `${profit < 0 ? '-' : ''}฿${Math.abs(profit).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
            profitEl.className = profit >= 0 ? "text-success" : "text-danger";
        }
        if (marginEl) {
            marginEl.textContent = `${margin.toFixed(1)}%`;
        }
    }

    const prodCropState = { active: false, zoom: 1, offsetX: 0, offsetY: 0, dragging: false, startX: 0, startY: 0 };

    function updateProdCropTransform() {
        const previewImg = document.getElementById("prod-image-preview");
        const zoomVal = document.getElementById("prod-crop-zoom-val");
        if (previewImg) {
            if (prodCropState.active) {
                previewImg.style.transform = `translate(${prodCropState.offsetX}px, ${prodCropState.offsetY}px) scale(${prodCropState.zoom})`;
                previewImg.style.transformOrigin = "center center";
            } else {
                previewImg.style.transform = "";
            }
        }
        if (zoomVal) zoomVal.textContent = `${prodCropState.zoom.toFixed(1)}x`;
    }

    function exitProdCropMode() {
        prodCropState.active = false;
        prodCropState.zoom = 1;
        prodCropState.offsetX = 0;
        prodCropState.offsetY = 0;
        const dropzone = document.getElementById("prod-image-dropzone");
        const panel = document.getElementById("prod-crop-panel");
        const zoomInput = document.getElementById("prod-crop-zoom");
        if (dropzone) dropzone.classList.remove("crop-mode", "ratio-4-3");
        if (panel) panel.classList.add("hidden");
        if (zoomInput) zoomInput.value = "1";
        updateProdCropTransform();
    }

    function setProdModalImage(src) {
        exitProdCropMode();
        const hiddenInput = document.getElementById("prod-image-data");
        const previewImg = document.getElementById("prod-image-preview");
        const placeholder = document.getElementById("prod-image-placeholder");
        const removeBtn = document.getElementById("btn-prod-remove-img");
        const cropBtn = document.getElementById("btn-prod-crop-toggle");
        const urlInput = document.getElementById("prod-image-url");

        const cleanSrc = String(src || "").trim();
        if (hiddenInput) hiddenInput.value = cleanSrc;

        if (cleanSrc) {
            if (previewImg) {
                previewImg.src = cleanSrc;
                previewImg.classList.remove("hidden");
            }
            if (placeholder) placeholder.classList.add("hidden");
            if (removeBtn) removeBtn.classList.remove("hidden");
            if (cropBtn) cropBtn.classList.remove("hidden");
            if (urlInput && !cleanSrc.startsWith("data:")) urlInput.value = cleanSrc;
            if (urlInput && cleanSrc.startsWith("data:")) urlInput.value = "";
        } else {
            if (previewImg) {
                previewImg.src = "";
                previewImg.classList.add("hidden");
            }
            if (placeholder) placeholder.classList.remove("hidden");
            if (removeBtn) removeBtn.classList.add("hidden");
            if (cropBtn) cropBtn.classList.add("hidden");
            if (urlInput) urlInput.value = "";
        }
    }

    function updateProdUnlimitedStockUI() {
        const isUnlimited = Boolean(document.getElementById("prod-unlimited-stock")?.checked);
        const stockControls = document.getElementById("prod-stock-controls-wrap");
        const quickBtns = document.getElementById("prod-stock-quick-btns");
        const stockInput = document.getElementById("prod-stock");
        const lowStockInput = document.getElementById("prod-low-stock");

        if (stockControls) stockControls.classList.toggle("prod-stock-disabled", isUnlimited);
        if (quickBtns) quickBtns.classList.toggle("prod-stock-disabled", isUnlimited);
        if (stockInput) {
            stockInput.required = !isUnlimited;
            stockInput.disabled = isUnlimited;
        }
        if (lowStockInput) lowStockInput.disabled = isUnlimited;
    }

    function compressProductImageFile(file, maxDim = 420, quality = 0.82) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (ev) => {
                const img = new Image();
                img.onload = () => {
                    let w = img.width;
                    let h = img.height;
                    if (w > maxDim || h > maxDim) {
                        if (w >= h) {
                            h = Math.round((h * maxDim) / w);
                            w = maxDim;
                        } else {
                            w = Math.round((w * maxDim) / h);
                            h = maxDim;
                        }
                    }
                    const canvas = document.createElement("canvas");
                    canvas.width = w;
                    canvas.height = h;
                    const ctx = canvas.getContext("2d");
                    ctx.fillStyle = "#ffffff";
                    ctx.fillRect(0, 0, w, h);
                    ctx.drawImage(img, 0, 0, w, h);
                    resolve(canvas.toDataURL("image/jpeg", quality));
                };
                img.onerror = reject;
                img.src = ev.target.result;
            };
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
    }

    function renderProdModalOptionsChecklist(productId, categoryId) {
        const container = document.getElementById("prod-options-checklist");
        if (!container) return;
        const groups = store.productOptions || [];
        if (groups.length === 0) {
            container.innerHTML = `<div class="text-muted" style="grid-column: 1/-1; font-size: 0.82rem; padding: 0.5rem 0;">ยังไม่มีกลุ่มตัวเลือกสินค้า — กด "+ จัดการคลังตัวเลือก" เพื่อสร้าง</div>`;
            return;
        }
        container.innerHTML = groups.map(grp => {
            const byProduct = productId && Array.isArray(grp.applicableProducts) && grp.applicableProducts.includes(productId);
            const byCategory = categoryId && Array.isArray(grp.applicableCategories) && grp.applicableCategories.includes(categoryId);
            const checked = Boolean(byProduct || byCategory);
            const choicesPreview = (grp.choices || []).map(c => c.name).join(", ") || "ไม่มีตัวเลือกย่อย";
            return `
                <label class="prod-option-chip ${checked ? 'selected' : ''}" data-group-id="${grp.id}">
                    <input type="checkbox" class="prod-opt-checkbox" value="${grp.id}" ${checked ? 'checked' : ''} data-by-cat="${byCategory ? '1' : '0'}">
                    <div class="prod-option-chip-info">
                        <div class="prod-option-chip-title">
                            <span>${grp.name}</span>
                            ${byCategory ? '<span class="prod-option-cat-badge">ตามหมวดหมู่</span>' : ''}
                        </div>
                        <div class="prod-option-chip-choices" title="${choicesPreview}">${choicesPreview}</div>
                    </div>
                </label>
            `;
        }).join("");

        container.querySelectorAll(".prod-opt-checkbox").forEach(cb => {
            cb.addEventListener("change", () => {
                const chip = cb.closest(".prod-option-chip");
                if (chip) chip.classList.toggle("selected", cb.checked);
            });
        });
    }

    // Bind Product Modal interactive controls once
    const prodFileInput = document.getElementById("prod-image-file");
    const prodDropzone = document.getElementById("prod-image-dropzone");
    const btnProdUploadImg = document.getElementById("btn-prod-upload-img");
    const btnProdRemoveImg = document.getElementById("btn-prod-remove-img");
    const prodImageUrlInput = document.getElementById("prod-image-url");

    const handleProdImageFile = async (file) => {
        if (!file || !file.type.startsWith("image/")) return;
        try {
            const compressed = await compressProductImageFile(file);
            setProdModalImage(compressed);
        } catch (err) {
            console.error("Image compress error:", err);
        }
    };

    if (prodDropzone && prodFileInput) {
        prodDropzone.addEventListener("click", () => {
            if (prodCropState.active) return; // Don't open file dialog while cropping
            prodFileInput.click();
        });
        prodDropzone.addEventListener("pointerdown", (e) => {
            if (!prodCropState.active) return;
            e.preventDefault();
            prodCropState.dragging = true;
            prodCropState.startX = e.clientX - prodCropState.offsetX;
            prodCropState.startY = e.clientY - prodCropState.offsetY;
            prodDropzone.setPointerCapture?.(e.pointerId);
        });
        prodDropzone.addEventListener("pointermove", (e) => {
            if (!prodCropState.active || !prodCropState.dragging) return;
            prodCropState.offsetX = e.clientX - prodCropState.startX;
            prodCropState.offsetY = e.clientY - prodCropState.startY;
            updateProdCropTransform();
        });
        const stopDrag = () => { prodCropState.dragging = false; };
        prodDropzone.addEventListener("pointerup", stopDrag);
        prodDropzone.addEventListener("pointercancel", stopDrag);

        prodDropzone.addEventListener("dragover", (e) => {
            e.preventDefault();
            prodDropzone.classList.add("drag-over");
        });
        prodDropzone.addEventListener("dragleave", () => prodDropzone.classList.remove("drag-over"));
        prodDropzone.addEventListener("drop", (e) => {
            e.preventDefault();
            prodDropzone.classList.remove("drag-over");
            const file = e.dataTransfer?.files?.[0];
            if (file) handleProdImageFile(file);
        });
    }

    document.getElementById("btn-prod-crop-toggle")?.addEventListener("click", () => {
        const panel = document.getElementById("prod-crop-panel");
        const ratioSel = document.getElementById("prod-crop-ratio");
        if (prodCropState.active) {
            exitProdCropMode();
            return;
        }
        prodCropState.active = true;
        prodCropState.zoom = 1;
        prodCropState.offsetX = 0;
        prodCropState.offsetY = 0;
        if (prodDropzone) {
            prodDropzone.classList.add("crop-mode");
            prodDropzone.classList.toggle("ratio-4-3", (ratioSel?.value || "4:3") === "4:3");
        }
        if (panel) panel.classList.remove("hidden");
        updateProdCropTransform();
    });

    document.getElementById("prod-crop-zoom")?.addEventListener("input", (e) => {
        prodCropState.zoom = parseFloat(e.target.value) || 1;
        updateProdCropTransform();
    });

    document.getElementById("prod-crop-ratio")?.addEventListener("change", (e) => {
        if (prodDropzone) prodDropzone.classList.toggle("ratio-4-3", e.target.value === "4:3");
    });

    document.getElementById("btn-prod-crop-reset")?.addEventListener("click", () => {
        prodCropState.zoom = 1;
        prodCropState.offsetX = 0;
        prodCropState.offsetY = 0;
        const zoomInput = document.getElementById("prod-crop-zoom");
        if (zoomInput) zoomInput.value = "1";
        updateProdCropTransform();
    });

    document.getElementById("btn-prod-crop-apply")?.addEventListener("click", () => {
        const previewImg = document.getElementById("prod-image-preview");
        if (!previewImg || !previewImg.src || !prodDropzone) return;
        try {
            const ratioVal = document.getElementById("prod-crop-ratio")?.value || "4:3";
            const outW = 420;
            const outH = ratioVal === "4:3" ? 315 : 420;
            const boxRect = prodDropzone.getBoundingClientRect();
            const scaleToOutX = outW / (boxRect.width || 260);
            const scaleToOutY = outH / (boxRect.height || 260);

            const canvas = document.createElement("canvas");
            canvas.width = outW;
            canvas.height = outH;
            const ctx = canvas.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, outW, outH);

            // Replicate CSS object-fit: cover + user pan & zoom
            const natW = previewImg.naturalWidth || outW;
            const natH = previewImg.naturalHeight || outH;
            const coverScale = Math.max(outW / natW, outH / natH);
            const drawW = natW * coverScale * prodCropState.zoom;
            const drawH = natH * coverScale * prodCropState.zoom;
            const dx = (outW - drawW) / 2 + (prodCropState.offsetX * scaleToOutX);
            const dy = (outH - drawH) / 2 + (prodCropState.offsetY * scaleToOutY);

            ctx.drawImage(previewImg, dx, dy, drawW, drawH);
            const croppedDataUrl = canvas.toDataURL("image/jpeg", 0.85);
            setProdModalImage(croppedDataUrl);
            if (window.showToast) window.showToast("ครอปและจัดตำแหน่งรูปภาพเรียบร้อยแล้ว", "success", 1500);
        } catch (cropErr) {
            console.warn("Crop failed (possibly cross-origin URL):", cropErr);
            if (window.showToast) window.showToast("ไม่สามารถครอปรูปจากลิงก์ภายนอกได้ กรุณาอัปโหลดไฟล์รูปจากเครื่อง", "warning");
        }
    });

    document.getElementById("prod-unlimited-stock")?.addEventListener("change", updateProdUnlimitedStockUI);

    document.getElementById("btn-prod-duplicate")?.addEventListener("click", () => {
        const curId = document.getElementById("prod-id")?.value;
        if (!curId) return;
        const copied = store.duplicateProduct(curId);
        if (copied) {
            renderAllViews();
            openProductModal(copied);
            if (window.showToast) window.showToast(`คัดลอกเป็น "${copied.name}" แล้ว — แก้ชื่อและราคาได้เลย`, "success");
        }
    });
    if (btnProdUploadImg && prodFileInput) {
        btnProdUploadImg.addEventListener("click", () => prodFileInput.click());
    }
    if (prodFileInput) {
        prodFileInput.addEventListener("change", (e) => {
            const file = e.target.files?.[0];
            if (file) handleProdImageFile(file);
            prodFileInput.value = "";
        });
    }
    if (btnProdRemoveImg) {
        btnProdRemoveImg.addEventListener("click", () => setProdModalImage(""));
    }
    if (prodImageUrlInput) {
        prodImageUrlInput.addEventListener("change", () => {
            const url = prodImageUrlInput.value.trim();
            if (url) setProdModalImage(url);
        });
    }

    document.getElementById("prod-price")?.addEventListener("input", updateProdModalProfitPreview);
    document.getElementById("prod-cost")?.addEventListener("input", updateProdModalProfitPreview);
    document.getElementById("prod-category")?.addEventListener("change", (e) => {
        const pid = document.getElementById("prod-id")?.value || "";
        renderProdModalOptionsChecklist(pid, e.target.value);
    });

    document.querySelectorAll(".prod-stock-delta").forEach(btn => {
        btn.addEventListener("click", () => {
            const stockEl = document.getElementById("prod-stock");
            if (!stockEl) return;
            const delta = parseInt(btn.getAttribute("data-delta"), 10) || 0;
            const cur = parseInt(stockEl.value, 10) || 0;
            stockEl.value = Math.max(0, cur + delta);
        });
    });

    document.getElementById("btn-prod-manage-options")?.addEventListener("click", () => {
        if (productModal) productModal.classList.add("hidden");
        const navOptBtn = document.querySelector('[data-view="product-options"], [data-target="view-product-options"]');
        if (navOptBtn) navOptBtn.click();
    });

    document.querySelectorAll("#btn-add-product").forEach(btn => {
        btn.addEventListener("click", () => {
            openProductModal(null);
        });
    });

    document.querySelectorAll("#inventory-cat-filter").forEach(filter => {
        filter.addEventListener("change", (e) => {
            document.querySelectorAll("#inventory-cat-filter").forEach(f => f.value = e.target.value);
            renderInventoryView();
        });
    });

    document.querySelectorAll("#inventory-search-input").forEach(input => {
        input.addEventListener("input", (e) => {
            document.querySelectorAll("#inventory-search-input").forEach(i => i.value = e.target.value);
            renderInventoryView();
        });
    });

    function openProductModal(product) {
        if (!productForm) return;
        productForm.reset();

        const titleEl = document.getElementById("modal-product-title");
        const lowStockEl = document.getElementById("prod-low-stock");
        const activeEl = document.getElementById("prod-active");
        const unlimitedEl = document.getElementById("prod-unlimited-stock");
        const grabEl = document.getElementById("prod-price-grab");
        const lmEl = document.getElementById("prod-price-lineman");
        const dupBtn = document.getElementById("btn-prod-duplicate");
        const catSelect = document.getElementById("prod-category");

        if (product) {
            if (titleEl) titleEl.innerHTML = `<i data-lucide="edit-3"></i> แก้ไขสินค้า: ${product.name}`;
            document.getElementById("prod-id").value = product.id;
            document.getElementById("prod-name").value = product.name;
            document.getElementById("prod-sku").value = product.sku || "";
            if (catSelect) catSelect.value = product.category;
            document.getElementById("prod-price").value = product.price;
            const costEl = document.getElementById("prod-cost");
            if (costEl) costEl.value = product.cost !== undefined ? product.cost : "";
            document.getElementById("prod-stock").value = product.stock !== undefined ? product.stock : 0;
            if (lowStockEl) lowStockEl.value = product.lowStockThreshold !== undefined ? product.lowStockThreshold : 5;
            if (activeEl) activeEl.checked = product.isActive !== false;
            if (unlimitedEl) unlimitedEl.checked = Boolean(product.unlimitedStock);
            if (grabEl) grabEl.value = product.channelPrices?.grab || "";
            if (lmEl) lmEl.value = product.channelPrices?.lineman || "";
            if (dupBtn) dupBtn.classList.remove("hidden");
            setProdModalImage(product.image || "");
            renderProdModalOptionsChecklist(product.id, product.category);
        } else {
            if (titleEl) titleEl.innerHTML = `<i data-lucide="package-plus"></i> เพิ่มสินค้าใหม่`;
            document.getElementById("prod-id").value = "";
            document.getElementById("prod-stock").value = 100;
            if (lowStockEl) lowStockEl.value = 5;
            if (activeEl) activeEl.checked = true;
            if (unlimitedEl) unlimitedEl.checked = false;
            if (grabEl) grabEl.value = "";
            if (lmEl) lmEl.value = "";
            if (dupBtn) dupBtn.classList.add("hidden");
            setProdModalImage("");
            renderProdModalOptionsChecklist("", catSelect ? catSelect.value : "");
        }

        updateProdUnlimitedStockUI();
        updateProdModalProfitPreview();
        refreshIcons();
        productModal.classList.remove("hidden");
    }

    if (productForm) {
        productForm.addEventListener("submit", (e) => {
            e.preventDefault();
            const imageVal = document.getElementById("prod-image-data")?.value?.trim()
                || document.getElementById("prod-image-url")?.value?.trim()
                || "";
            const isUnlimited = Boolean(document.getElementById("prod-unlimited-stock")?.checked);
            const grabPrice = parseFloat(document.getElementById("prod-price-grab")?.value);
            const lmPrice = parseFloat(document.getElementById("prod-price-lineman")?.value);

            const data = {
                id: document.getElementById("prod-id").value,
                name: document.getElementById("prod-name").value.trim(),
                sku: document.getElementById("prod-sku").value.trim(),
                category: document.getElementById("prod-category").value,
                price: parseFloat(document.getElementById("prod-price").value) || 0,
                cost: parseFloat(document.getElementById("prod-cost")?.value) || 0,
                stock: isUnlimited ? 9999 : (parseInt(document.getElementById("prod-stock").value, 10) || 0),
                unlimitedStock: isUnlimited,
                lowStockThreshold: parseInt(document.getElementById("prod-low-stock")?.value, 10) || 5,
                isActive: document.getElementById("prod-active") ? document.getElementById("prod-active").checked : true,
                channelPrices: {
                    grab: !isNaN(grabPrice) && grabPrice > 0 ? grabPrice : null,
                    lineman: !isNaN(lmPrice) && lmPrice > 0 ? lmPrice : null
                },
                image: imageVal,
                icon: ""
            };

            const savedProd = store.saveProduct(data);
            const savedId = savedProd && savedProd.id ? savedProd.id : data.id;

            // Sync checked Option Groups with this product's applicableProducts
            if (savedId && Array.isArray(store.productOptions)) {
                const checkedGroupIds = new Set(
                    Array.from(document.querySelectorAll("#prod-options-checklist .prod-opt-checkbox:checked"))
                        .map(cb => cb.value)
                );
                let optionsChanged = false;
                store.productOptions.forEach(grp => {
                    if (!Array.isArray(grp.applicableProducts)) grp.applicableProducts = [];
                    const hasProd = grp.applicableProducts.includes(savedId);
                    const shouldHave = checkedGroupIds.has(grp.id);
                    if (shouldHave && !hasProd) {
                        grp.applicableProducts.push(savedId);
                        optionsChanged = true;
                    } else if (!shouldHave && hasProd) {
                        grp.applicableProducts = grp.applicableProducts.filter(id => id !== savedId);
                        optionsChanged = true;
                    }
                });
                if (optionsChanged) {
                    store.save();
                    if (typeof store.triggerMasterSync === "function") store.triggerMasterSync("options");
                }
            }

            productModal.classList.add("hidden");
            renderAllViews();
            if (window.showToast) window.showToast(`บันทึกสินค้า "${data.name}" เรียบร้อยแล้ว`, "success");
        });
    }

    // ----------------------------------------------------------------------
    // GOOGLE SHEETS EXPORT / IMPORT & LIVE SYNC HANDLERS
    // ----------------------------------------------------------------------
    const modalGSheetsSync = document.getElementById("modal-google-sheets-sync");

    function downloadCSV(csvContent, filename) {
        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const link = document.createElement("a");
        const url = URL.createObjectURL(blob);
        link.setAttribute("href", url);
        link.setAttribute("download", filename);
        link.style.visibility = "hidden";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }

    // Export Products & Stock ONLY to Google Sheets / Excel compatible CSV (SMART POS DATABASE format)
    document.getElementById("btn-export-gsheets")?.addEventListener("click", () => {
        const data = store.generateGoogleSheetsData();
        const csv1 = store.arrayToCSV(data.sheet1.rows);
        downloadCSV(csv1, `SMART_POS_เมนูสินค้าและสต็อก_${new Date().toISOString().slice(0, 10)}.csv`);
        if (window.showToast) window.showToast("ส่งออกตาราง 'เมนูสินค้าและสต็อก' (CSV) เรียบร้อย — แก้ไขใน Excel แล้วนำเข้ากลับมาอัปเดตได้ทันที!", "success");
    });

    // Export Product Options Library to Google Sheets CSV
    document.getElementById("btn-export-options-gsheets")?.addEventListener("click", () => {
        const data = store.generateGoogleSheetsData();
        const csv2 = store.arrayToCSV(data.sheet2.rows);
        downloadCSV(csv2, `GoogleSheets_POS_ตัวเลือกสินค้า_${new Date().toISOString().slice(0, 10)}.csv`);
        if (window.showToast) window.showToast("ส่งออกคลังตัวเลือกสินค้า (Sheet 2) เรียบร้อยแล้ว!", "success");
    });

    // Import Products from CSV
    document.getElementById("input-import-products-csv")?.addEventListener("change", (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (evt) => {
            try {
                const text = evt.target.result;
                const lines = text.split(/\r\n|\n/).filter(line => line.trim());
                if (lines.length < 2) {
                    alert("ไฟล์ CSV ไม่มีข้อมูลเพียงพอ");
                    return;
                }

                function parseCSVLine(line) {
                    const result = [];
                    let cur = "";
                    let inQuotes = false;
                    for (let i = 0; i < line.length; i++) {
                        const char = line[i];
                        if (char === '"' && i + 1 < line.length && line[i+1] === '"') {
                            cur += '"';
                            i++;
                        } else if (char === '"') {
                            inQuotes = !inQuotes;
                        } else if (char === ',' && !inQuotes) {
                            result.push(cur.trim());
                            cur = "";
                        } else {
                            cur += char;
                        }
                    }
                    result.push(cur.trim());
                    return result;
                }

                const headers = parseCSVLine(lines[0]).map(h => h.replace(/^\ufeff/, '').replace(/^"|"$/g, ''));
                
                let updatedCount = 0;
                let addedCount = 0;
                let newCategoriesCount = 0;
                const warnings = [];
                const seenIdsInCsv = new Set();

                for (let i = 1; i < lines.length; i++) {
                    const values = parseCSVLine(lines[i]).map(v => v.replace(/^"|"$/g, ''));
                    if (values.length < 2) continue;

                    const rowObj = {};
                    headers.forEach((h, idx) => {
                        rowObj[h] = values[idx] !== undefined ? values[idx] : "";
                    });

                    const idVal = (rowObj["รหัสสินค้า"] || rowObj["รหัสสินค้า (ID)"] || rowObj["id"] || rowObj["ID"] || "").trim();
                    const sku = (rowObj["รหัส SKU"] || rowObj["sku"] || rowObj["SKU"] || "").trim();
                    const name = (rowObj["ชื่อสินค้า"] || rowObj["name"] || "").trim();
                    const rawPriceStr = String(rowObj["ราคาขาย (บาท)"] ?? rowObj["ราคาขาย (฿)"] ?? rowObj["ราคา (บาท)"] ?? rowObj["ราคาขาย"] ?? rowObj["price"] ?? "").trim();
                    const rawCostStr = String(rowObj["ต้นทุน (บาท)"] ?? rowObj["ต้นทุน (฿)"] ?? rowObj["ต้นทุน"] ?? rowObj["cost"] ?? "").trim();
                    const rawStockStr = String(rowObj["จำนวนคงเหลือ (สต็อก)"] ?? rowObj["สต๊อกสินค้า"] ?? rowObj["สต็อก"] ?? rowObj["stock"] ?? "").trim();

                    if (!name) continue;

                    const parsedPrice = parseFloat(rawPriceStr.replace(/,/g, ""));
                    const isVariablePrice = rawPriceStr !== "" && isNaN(parsedPrice);
                    const price = isNaN(parsedPrice) ? 0 : parsedPrice;
                    const parsedCost = parseFloat(rawCostStr.replace(/,/g, ""));
                    const cost = isNaN(parsedCost) ? 0 : parsedCost;
                    const parsedStock = parseFloat(rawStockStr.replace(/,/g, ""));
                    const stock = isNaN(parsedStock) ? 0 : parsedStock;

                    const categoryName = (rowObj["หมวดหมู่"] || rowObj["category"] || "").trim();
                    const trackStockStr = (rowObj["ตัดสต็อกอัตโนมัติ"] || "").trim();
                    const statusStr = (rowObj["สถานะการขาย"] || "").trim();

                    // Determine trackStock & unlimitedStock accurately:
                    // If ตัดสต็อกอัตโนมัติ = ปิด/false (or blank with blank stock), treat as unlimitedStock = true so items are NOT marked 'หมด'!
                    const isTrackStock = trackStockStr
                        ? (trackStockStr === "เปิด" || trackStockStr.toLowerCase() === "true" || trackStockStr === "1")
                        : (rawStockStr !== "" && !isNaN(parsedStock));
                    const isUnlimitedStock = !isTrackStock;
                    const isActive = statusStr
                        ? !(statusStr === "ปิดขาย" || statusStr === "ปิด" || statusStr.toLowerCase() === "false")
                        : true;

                    // Collect data quality warnings for the owner
                    if (isVariablePrice) {
                        warnings.push(`• แถว ${i + 1} (${name}): ราคาเป็น "${rawPriceStr}" → ตั้งเป็น ฿0 ชั่วคราว (กรุณากำหนดราคาจริง)`);
                    }
                    if (!isVariablePrice && price > 0 && cost > price) {
                        warnings.push(`• แถว ${i + 1} (${name}): ต้นทุน (฿${cost}) สูงกว่าราคาขาย (฿${price})`);
                    }
                    if (idVal && seenIdsInCsv.has(idVal)) {
                        warnings.push(`• แถว ${i + 1} (${name}): รหัสสินค้าซ้ำในไฟล์ (${idVal})`);
                    }
                    if (idVal) seenIdsInCsv.add(idVal);

                    // Match or auto-create category; blank category goes to dedicated "ไม่ระบุหมวดหมู่" (never dumped into Coffee!)
                    const effectiveCatName = categoryName || "ไม่ระบุหมวดหมู่";
                    let catObj = store.categories.find(c =>
                        c.id === effectiveCatName ||
                        (c.name || "").trim().toLowerCase() === effectiveCatName.toLowerCase()
                    );
                    if (!catObj) {
                        const newCatId = effectiveCatName === "ไม่ระบุหมวดหมู่"
                            ? "cat_uncategorized"
                            : ("cat_" + Date.now() + "_" + i);
                        catObj = { id: newCatId, name: effectiveCatName };
                        store.categories.push(catObj);
                        newCategoriesCount++;
                    }
                    const catId = catObj.id;

                    // Match existing product STRICTLY: ID first -> SKU (only if no conflicting ID) -> Name (only if no ID/SKU)
                    // Prevents distinct products with same name (e.g. Hot Americano 10075 vs 10206, Rudolph 10132 vs 10191) from overwriting each other!
                    let existing = null;
                    if (idVal) {
                        existing = store.products.find(p => String(p.id) === idVal);
                    }
                    if (!existing && sku && !idVal) {
                        existing = store.products.find(p => p.sku && String(p.sku) === sku);
                    }
                    if (!existing && !idVal && !sku) {
                        existing = store.products.find(p => p.name === name);
                    }

                    if (existing) {
                        existing.name = name;
                        if (sku) existing.sku = sku;
                        existing.price = price;
                        existing.cost = cost;
                        existing.stock = stock;
                        existing.category = catId;
                        existing.trackStock = isTrackStock;
                        existing.unlimitedStock = isUnlimitedStock;
                        existing.isActive = isActive;
                        existing.isVariablePrice = isVariablePrice;
                        existing.updatedAt = new Date().toISOString();
                        updatedCount++;
                    } else {
                        store.products.push({
                            id: idVal || ("p_" + (Date.now() + i)),
                            sku: sku || idVal || ("SKU-" + Math.floor(1000 + Math.random() * 9000)),
                            name: name,
                            category: catId,
                            price: price,
                            cost: cost,
                            stock: stock,
                            trackStock: isTrackStock,
                            unlimitedStock: isUnlimitedStock,
                            isActive: isActive,
                            isVariablePrice: isVariablePrice,
                            optionGroupIds: [],
                            icon: "📦",
                            updatedAt: new Date().toISOString()
                        });
                        addedCount++;
                    }
                }

                store.save();
                renderAllViews();

                // Background sync to Google Sheets if configured
                let cloudNote = "";
                if (window.posGoogleSync && window.posGoogleSync.isConfigured() && typeof window.posGoogleSync.syncProducts === "function") {
                    cloudNote = "\n☁️ กำลังซิงค์รายการสินค้าขึ้น Google Sheets อัตโนมัติ...";
                    window.posGoogleSync.syncProducts(store.products, store.categories).catch(err => console.warn("[CSV Import] Cloud sync warning:", err));
                }

                const warnText = warnings.length > 0
                    ? `\n\n⚠️ พบข้อควรตรวจสอบ ${warnings.length} รายการ:\n${warnings.slice(0, 8).join("\n")}${warnings.length > 8 ? `\n...และอีก ${warnings.length - 8} รายการ` : ""}`
                    : "";
                alert(`✅ นำเข้าข้อมูลสินค้า (CSV) สำเร็จ!\n• เพิ่มสินค้าใหม่: ${addedCount} รายการ\n• อัปเดตสินค้าเดิม: ${updatedCount} รายการ\n• สร้างหมวดหมู่ใหม่: ${newCategoriesCount} หมวดหมู่${cloudNote}${warnText}`);
            } catch (err) {
                alert(`❌ เกิดข้อผิดพลาดในการอ่านไฟล์ CSV: ${err.message}`);
            }
        };
        reader.readAsText(file, "UTF-8");
        e.target.value = "";
    });

    // Helper: unified Google Apps Script Web App URL (always pre-filled from posGoogleSync)
    function getUnifiedGSheetsUrl() {
        const inputVal = (document.getElementById("gsheets-webapp-url")?.value || "").trim();
        const shopUrl = (store.shopInfo && store.shopInfo.googleSheetsWebAppUrl) ? store.shopInfo.googleSheetsWebAppUrl.trim() : "";
        const syncUrl = (window.posGoogleSync && window.posGoogleSync.getScriptUrl) ? window.posGoogleSync.getScriptUrl().trim() : "";
        return inputVal || shopUrl || syncUrl || "";
    }

    // Open Modal Google Sheets Sync (always pre-fill Web App URL automatically)
    function openGSheetsSyncModal() {
        if (!modalGSheetsSync) return;
        const urlInput = document.getElementById("gsheets-webapp-url");
        const scriptArea = document.getElementById("gas-script-code");

        const resolvedUrl = (store.shopInfo && store.shopInfo.googleSheetsWebAppUrl) ||
            (window.posGoogleSync && window.posGoogleSync.getScriptUrl ? window.posGoogleSync.getScriptUrl() : "");
        if (urlInput) urlInput.value = resolvedUrl || "";
        if (scriptArea) scriptArea.value = store.getGoogleAppsScriptCode();

        modalGSheetsSync.classList.remove("hidden");
        refreshIcons();
    }

    document.getElementById("btn-open-gsheets-modal")?.addEventListener("click", openGSheetsSyncModal);
    document.getElementById("btn-open-gsheets-modal-2")?.addEventListener("click", openGSheetsSyncModal);

    // Save Web App URL (unified across shopInfo & posGoogleSync)
    document.getElementById("btn-save-gsheets-url")?.addEventListener("click", () => {
        const url = document.getElementById("gsheets-webapp-url")?.value.trim();
        if (!store.shopInfo) store.shopInfo = {};
        store.shopInfo.googleSheetsWebAppUrl = url;
        if (window.posGoogleSync && window.posGoogleSync.setScriptUrl && url) {
            window.posGoogleSync.setScriptUrl(url);
        }
        store.save();
        if (window.showToast) window.showToast("บันทึก Google Apps Script Web App URL เรียบร้อยแล้ว", "success");
    });

    // Copy GAS Script
    document.getElementById("btn-copy-gas-script")?.addEventListener("click", () => {
        const codeToCopy = (store && store.getGoogleAppsScriptCode) 
            ? store.getGoogleAppsScriptCode() 
            : (document.getElementById("gas-script-code")?.value || "");
        if (codeToCopy) {
            navigator.clipboard.writeText(codeToCopy);
            if (window.showToast) window.showToast("คัดลอกโค้ด Google Apps Script เวอร์ชันล่าสุดเรียบร้อยแล้ว!", "success");
        }
    });

    // Push Sync to Google Sheets (uses standard SYNC_PRODUCTS + SYNC_PRODUCT_OPTIONS actions)
    document.getElementById("btn-sync-push-gsheets")?.addEventListener("click", async () => {
        const url = getUnifiedGSheetsUrl();
        if (!url) {
            alert("กรุณาใส่ Google Apps Script Web App URL ก่อนทำการ Push");
            return;
        }
        if (window.posGoogleSync && window.posGoogleSync.setScriptUrl) {
            window.posGoogleSync.setScriptUrl(url);
        }

        const btn = document.getElementById("btn-sync-push-gsheets");
        const origText = btn ? btn.innerHTML : "";
        if (btn) { btn.disabled = true; btn.innerHTML = '<i data-lucide="loader-2" class="spin"></i> กำลังส่งข้อมูล...'; if (window.lucide) window.lucide.createIcons(); }

        try {
            const res = await window.posGoogleSync.syncProducts(store.products, store.categories);
            if (typeof window.posGoogleSync.syncProductOptions === "function" && Array.isArray(store.productOptions)) {
                await window.posGoogleSync.syncProductOptions(store.productOptions).catch(() => {});
            }
            try {
                if (typeof BroadcastChannel !== "undefined") {
                    const ch = new BroadcastChannel("nimbus_pos_realtime_catalog");
                    ch.postMessage({ type: "products_updated", ts: Date.now() });
                    ch.close();
                }
            } catch (bcErr) {}
            const cnt = (res && res.count !== undefined) ? res.count : store.products.length;
            alert(`✅ ส่งข้อมูลเข้า Google Sheets สำเร็จ! (${cnt} รายการ)\nเครื่องอื่นที่เปิดเว็บอยู่จะอัปเดตตามอัตโนมัติ`);
        } catch (err) {
            alert(`❌ เกิดข้อผิดพลาดในการส่งข้อมูล: ${err.message}`);
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = origText; if (window.lucide) window.lucide.createIcons(); }
        }
    });

    // Real-Time Pull Helper (reused by manual Pull button + Real-Time 20s poller + window focus)
    let _isPullingCatalog = false;
    let _catalogPullBackoffUntil = 0;
    async function pullCatalogFromGoogleSheets(isManual = false) {
        if (_isPullingCatalog) return;
        if (!isManual && Date.now() < _catalogPullBackoffUntil) return;
        if (!window.posGoogleSync || !window.posGoogleSync.isConfigured() || typeof window.posGoogleSync.fetchProducts !== "function") {
            if (isManual) alert("กรุณาใส่ Google Apps Script Web App URL ก่อนทำการ Pull");
            return;
        }
        _isPullingCatalog = true;
        try {
            const res = await window.posGoogleSync.fetchProducts();
            _catalogPullBackoffUntil = 0;
            if (res && res.status === "success" && Array.isArray(res.products) && res.products.length > 0) {
                const applied = store.applyRemoteProducts(res.products);
                if (applied.changed) {
                    renderAllViews();
                    if (!isManual && window.showToast) {
                        window.showToast(`🔄 ซิงค์เมนูสินค้าอัปเดตล่าสุดจาก Cloud แล้ว (${applied.count} รายการ)`, "info");
                    }
                }
                if (isManual) {
                    alert(`✅ ดึงข้อมูลสินค้าจาก Google Sheets สำเร็จ! (${applied.count} รายการ)`);
                }
            } else if (isManual) {
                alert("ℹ️ ยังไม่พบรายการสินค้าใน Google Sheets (หรือยังไม่ได้อัปเดตโค้ด Apps Script เวอร์ชันล่าสุดที่มี FETCH_PRODUCTS)");
            }
        } catch (err) {
            if (isManual) {
                alert(`❌ ดึงข้อมูลไม่สำเร็จ: ${err.message}`);
            } else {
                // Back off for 5 minutes if GAS hasn't been redeployed with FETCH_PRODUCTS yet (prevents console/network spam)
                _catalogPullBackoffUntil = Date.now() + (5 * 60 * 1000);
                console.warn("[RealtimeCatalogSync] Background pull paused 5m:", err.message || err);
            }
        } finally {
            _isPullingCatalog = false;
        }
    }

    // Pull Sync from Google Sheets (Manual Button)
    document.getElementById("btn-sync-pull-gsheets")?.addEventListener("click", async () => {
        const url = getUnifiedGSheetsUrl();
        if (!url) {
            alert("กรุณาใส่ Google Apps Script Web App URL ก่อนทำการ Pull");
            return;
        }
        if (window.posGoogleSync && window.posGoogleSync.setScriptUrl) {
            window.posGoogleSync.setScriptUrl(url);
        }

        const btn = document.getElementById("btn-sync-pull-gsheets");
        const origText = btn ? btn.innerHTML : "";
        if (btn) { btn.disabled = true; btn.innerHTML = '<i data-lucide="loader-2" class="spin"></i> กำลังดึงข้อมูล...'; if (window.lucide) window.lucide.createIcons(); }

        try {
            await pullCatalogFromGoogleSheets(true);
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = origText; if (window.lucide) window.lucide.createIcons(); }
        }
    });

    // Real-Time Two-Way Multi-Device & Multi-Tab Catalog Sync Engine
    (function startRealtimeCatalogSync() {
        // 1. Instant cross-tab sync via BroadcastChannel & localStorage events
        try {
            if (typeof BroadcastChannel !== "undefined") {
                const bc = new BroadcastChannel("nimbus_pos_realtime_catalog");
                bc.onmessage = (ev) => {
                    if (ev && ev.data && ev.data.type === "products_updated") {
                        store.init();
                        renderAllViews();
                    }
                };
            }
        } catch (e) {}
        window.addEventListener("storage", (ev) => {
            if (ev && ev.key === store.STORAGE_KEY && ev.newValue) {
                store.init();
                renderAllViews();
            }
        });
        // 2. Startup Cloud Pull + 20-second Real-Time Cloud Poll (when tab is active) + Window Focus Pull
        setTimeout(() => pullCatalogFromGoogleSheets(false), 1800);
        setInterval(() => {
            if (document.visibilityState === "visible") {
                pullCatalogFromGoogleSheets(false);
            }
        }, 20000);
        window.addEventListener("focus", () => {
            if (document.visibilityState === "visible") {
                pullCatalogFromGoogleSheets(false);
            }
        });
    })();

    // Open Discount Modal (also renders quick preset pills from Tab 3: ส่วนลด)
    function renderQuickDiscountPresetsInModal() {
        const wrap = document.getElementById("discount-presets-quick-list");
        if (!wrap) return;
        const activePresets = (store.getDiscountPresets ? store.getDiscountPresets() : []).filter(d => d && d.enabled !== false);
        if (activePresets.length === 0) {
            wrap.innerHTML = "";
            return;
        }
        wrap.innerHTML = `
            <div class="text-xs font-semibold text-muted" style="margin-bottom: 6px;">เลือกส่วนลดที่ตั้งไว้:</div>
            <div style="display: flex; flex-wrap: wrap; gap: 6px;">
                ${activePresets.map(d => `
                    <button type="button" class="btn btn-outline-primary btn-xs btn-apply-disc-preset" data-type="${d.type}" data-value="${d.value}" style="border-radius: 999px; padding: 4px 10px; font-weight: 700;">
                        🏷️ ${d.name} (${d.type === 'percent' ? `${d.value}%` : `฿${d.value}`})
                    </button>
                `).join("")}
            </div>
        `;
        wrap.querySelectorAll(".btn-apply-disc-preset").forEach(btn => {
            btn.addEventListener("click", () => {
                const t = btn.getAttribute("data-type") || "percent";
                const v = parseFloat(btn.getAttribute("data-value")) || 0;
                const label = (btn.textContent || "").replace(/🏷️\s*/, "").trim();
                store.setDiscount({ type: t, value: v, name: label });
                document.getElementById("modal-discount")?.classList.add("hidden");
                if (window.showToast) window.showToast(`ใช้ส่วนลด ${t === 'percent' ? v + '%' : '฿' + v} เรียบร้อยแล้ว`, "success", 1600);
            });
        });
    }

    // ----------------------------------------------------------------------
    // INVENTORY 3 SUB-TABS: (1) PRODUCTS, (2) CATEGORIES (COLOR/IMG), (3) DISCOUNTS
    // ----------------------------------------------------------------------
    document.querySelectorAll(".inv-subtab-btn[data-inv-subtab]").forEach(btn => {
        btn.addEventListener("click", () => {
            const targetId = btn.getAttribute("data-inv-subtab");
            document.querySelectorAll(".inv-subtab-btn").forEach(b => b.classList.toggle("active", b === btn));
            document.querySelectorAll(".inv-subtab-pane").forEach(p => p.classList.toggle("hidden", p.id !== targetId));
            if (targetId === "inv-subtab-categories") renderCategoryManager();
            if (targetId === "inv-subtab-discounts") renderDiscountPresetsManager();
            refreshIcons();
        });
    });

    let pendingCatEditImage = "";
    let pendingCatEditColor = "";

    function renderCategoryManager() {
        const tbody = document.getElementById("inventory-categories-table");
        if (!tbody) return;
        const cats = (store.categories || []).filter(c => c && c.id !== "cat_all");
        if (cats.length === 0) {
            tbody.innerHTML = `<tr><td colspan="4" class="text-center text-muted py-4">ยังไม่มีหมวดหมู่สินค้า</td></tr>`;
            return;
        }
        tbody.innerHTML = cats.map(c => {
            const cnt = (store.products || []).filter(p => p.category === c.id).length;
            const previewHtml = c.image
                ? `<img src="${c.image}" alt="${c.name}" style="width:44px;height:44px;border-radius:8px;object-fit:cover;border:1.5px solid ${c.color || '#cbd5e1'};">`
                : `<div style="width:44px;height:44px;border-radius:8px;background:${c.color || '#eef4ff'};border:1.5px solid ${c.color || '#93b4ff'};display:flex;align-items:center;justify-content:center;font-size:0.75rem;font-weight:700;color:${c.color ? '#fff' : '#364fc7'};">${c.name.slice(0,2)}</div>`;
            return `
                <tr>
                    <td>${previewHtml}</td>
                    <td><strong>${c.name}</strong>${c.color ? ` <span class="badge" style="background:${c.color};color:#fff;font-size:0.68rem;margin-left:6px;">${c.color}</span>` : ''}</td>
                    <td style="text-align:center;"><strong>${cnt}</strong> เมนู</td>
                    <td style="text-align:right; white-space:nowrap;">
                        <button type="button" class="btn btn-secondary btn-xs btn-edit-cat-item" data-id="${c.id}" style="margin-right:4px;"><i data-lucide="pencil"></i> แก้ไข</button>
                        <button type="button" class="btn btn-danger btn-xs btn-del-cat-item" data-id="${c.id}"><i data-lucide="trash-2"></i></button>
                    </td>
                </tr>
            `;
        }).join("");

        tbody.querySelectorAll(".btn-edit-cat-item").forEach(btn => {
            btn.addEventListener("click", () => {
                const cat = (store.categories || []).find(c => c.id === btn.getAttribute("data-id"));
                if (cat) openCategoryEditorModal(cat);
            });
        });
        tbody.querySelectorAll(".btn-del-cat-item").forEach(btn => {
            btn.addEventListener("click", () => {
                const cat = (store.categories || []).find(c => c.id === btn.getAttribute("data-id"));
                if (cat && confirm(`ต้องการลบหมวดหมู่ "${cat.name}" ใช่หรือไม่? (สินค้าในหมวดจะย้ายไป "ไม่ระบุหมวดหมู่")`)) {
                    store.deleteCategory(cat.id);
                    renderCategoryManager();
                    renderAllViews();
                }
            });
        });
        refreshIcons();
    }

    function openCategoryEditorModal(cat = null) {
        const modal = document.getElementById("modal-category-editor");
        if (!modal) return;
        document.getElementById("modal-category-editor-title").innerHTML = `<i data-lucide="folder"></i> ${cat ? 'แก้ไขหมวดหมู่สินค้า' : 'เพิ่มหมวดหมู่สินค้าใหม่'}`;
        document.getElementById("cat-edit-id").value = cat ? cat.id : "";
        document.getElementById("cat-edit-name").value = cat ? (cat.name || "") : "";
        pendingCatEditColor = cat ? (cat.color || "") : "";
        pendingCatEditImage = cat ? (cat.image || "") : "";
        const colorInp = document.getElementById("cat-edit-color");
        if (colorInp) colorInp.value = pendingCatEditColor || "#eef4ff";
        updateCatColorSwatchUI();
        updateCatImagePreviewUI();
        modal.classList.remove("hidden");
        refreshIcons();
    }

    function updateCatColorSwatchUI() {
        document.querySelectorAll("#cat-color-swatches .cat-swatch-btn").forEach(btn => {
            btn.classList.toggle("active", (btn.getAttribute("data-color") || "") === pendingCatEditColor);
        });
    }

    function updateCatImagePreviewUI() {
        const box = document.getElementById("cat-edit-image-preview");
        const rmBtn = document.getElementById("btn-cat-remove-image");
        if (!box) return;
        if (pendingCatEditImage) {
            box.innerHTML = `<img src="${pendingCatEditImage}" style="width:100%;height:100%;object-fit:cover;border-radius:8px;">`;
            if (rmBtn) rmBtn.classList.remove("hidden");
        } else {
            box.innerHTML = `<i data-lucide="image" style="width:24px;height:24px;opacity:0.45;"></i>`;
            if (rmBtn) rmBtn.classList.add("hidden");
            refreshIcons();
        }
    }

    document.getElementById("btn-add-category-item")?.addEventListener("click", () => openCategoryEditorModal(null));
    document.querySelectorAll("#cat-color-swatches .cat-swatch-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            pendingCatEditColor = btn.getAttribute("data-color") || "";
            const colorInp = document.getElementById("cat-edit-color");
            if (colorInp && pendingCatEditColor) colorInp.value = pendingCatEditColor;
            updateCatColorSwatchUI();
        });
    });
    document.getElementById("cat-edit-color")?.addEventListener("input", (e) => {
        pendingCatEditColor = e.target.value || "";
        updateCatColorSwatchUI();
    });
    document.getElementById("btn-cat-clear-color")?.addEventListener("click", () => {
        pendingCatEditColor = "";
        updateCatColorSwatchUI();
    });
    document.getElementById("btn-cat-remove-image")?.addEventListener("click", () => {
        pendingCatEditImage = "";
        const inp = document.getElementById("cat-edit-image-input");
        if (inp) inp.value = "";
        updateCatImagePreviewUI();
    });
    document.getElementById("cat-edit-image-input")?.addEventListener("change", (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            const img = new Image();
            img.onload = () => {
                const maxDim = 360;
                let w = img.width, h = img.height;
                if (w > maxDim || h > maxDim) {
                    if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; }
                    else { w = Math.round(w * maxDim / h); h = maxDim; }
                }
                const c = document.createElement("canvas");
                c.width = w; c.height = h;
                c.getContext("2d").drawImage(img, 0, 0, w, h);
                pendingCatEditImage = c.toDataURL("image/jpeg", 0.82);
                updateCatImagePreviewUI();
            };
            img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
    });
    document.getElementById("form-category-save")?.addEventListener("submit", (e) => {
        e.preventDefault();
        const id = document.getElementById("cat-edit-id").value;
        const name = document.getElementById("cat-edit-name").value.trim();
        if (!name) return;
        store.saveCategory({ id: id || null, name, color: pendingCatEditColor, image: pendingCatEditImage });
        document.getElementById("modal-category-editor")?.classList.add("hidden");
        renderCategoryManager();
        renderAllViews();
        if (window.showToast) window.showToast(`บันทึกหมวดหมู่ "${name}" เรียบร้อยแล้ว`, "success", 1800);
    });

    function renderDiscountPresetsManager() {
        const tbody = document.getElementById("inventory-discounts-table");
        if (!tbody) return;
        const list = store.getDiscountPresets ? store.getDiscountPresets() : [];
        if (list.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">ยังไม่มีรายการส่วนลด — กดปุ่ม "+ เพิ่มส่วนลดใหม่" ด้านบน</td></tr>`;
            return;
        }
        tbody.innerHTML = list.map(d => `
            <tr>
                <td><strong>${d.name}</strong></td>
                <td style="text-align:center;"><span class="badge badge-secondary">${d.type === 'percent' ? 'เปอร์เซ็นต์ (%)' : 'จำนวนเงิน (฿)'}</span></td>
                <td style="text-align:right; font-weight:800; color:var(--primary); font-variant-numeric:tabular-nums;">${d.type === 'percent' ? `${d.value}%` : `฿${Number(d.value || 0).toLocaleString()}`}</td>
                <td style="text-align:center;"><span class="badge ${d.enabled !== false ? 'badge-success' : 'badge-secondary'}">${d.enabled !== false ? 'เปิดใช้งาน' : 'ปิดใช้งาน'}</span></td>
                <td style="text-align:right; white-space:nowrap;">
                    <button type="button" class="btn btn-secondary btn-xs btn-edit-disc-preset" data-id="${d.id}" style="margin-right:4px;"><i data-lucide="pencil"></i> แก้ไข</button>
                    <button type="button" class="btn btn-danger btn-xs btn-del-disc-preset" data-id="${d.id}"><i data-lucide="trash-2"></i></button>
                </td>
            </tr>
        `).join("");
        tbody.querySelectorAll(".btn-edit-disc-preset").forEach(btn => {
            btn.addEventListener("click", () => {
                const item = store.getDiscountPresets().find(d => d.id === btn.getAttribute("data-id"));
                if (item) openDiscountPresetEditorModal(item);
            });
        });
        tbody.querySelectorAll(".btn-del-disc-preset").forEach(btn => {
            btn.addEventListener("click", () => {
                const item = store.getDiscountPresets().find(d => d.id === btn.getAttribute("data-id"));
                if (item && confirm(`ต้องการลบส่วนลด "${item.name}" ใช่หรือไม่?`)) {
                    store.deleteDiscountPreset(item.id);
                    renderDiscountPresetsManager();
                }
            });
        });
        refreshIcons();
    }

    function openDiscountPresetEditorModal(item = null) {
        const modal = document.getElementById("modal-discount-preset-editor");
        if (!modal) return;
        document.getElementById("modal-discount-preset-title").innerHTML = `<i data-lucide="percent"></i> ${item ? 'แก้ไขส่วนลด' : 'เพิ่มส่วนลดใหม่'}`;
        document.getElementById("disc-preset-id").value = item ? item.id : "";
        document.getElementById("disc-preset-name").value = item ? (item.name || "") : "";
        document.getElementById("disc-preset-type").value = item ? (item.type || "percent") : "percent";
        document.getElementById("disc-preset-value").value = item ? (item.value ?? "") : "";
        document.getElementById("disc-preset-active").checked = item ? (item.enabled !== false) : true;
        modal.classList.remove("hidden");
        refreshIcons();
    }

    document.getElementById("btn-add-discount-preset")?.addEventListener("click", () => openDiscountPresetEditorModal(null));
    document.getElementById("form-discount-preset-save")?.addEventListener("submit", (e) => {
        e.preventDefault();
        const id = document.getElementById("disc-preset-id").value;
        const name = document.getElementById("disc-preset-name").value.trim();
        const type = document.getElementById("disc-preset-type").value;
        const value = parseFloat(document.getElementById("disc-preset-value").value) || 0;
        const enabled = document.getElementById("disc-preset-active").checked;
        if (!name) return;
        store.saveDiscountPreset({ id: id || null, name, type, value, enabled });
        document.getElementById("modal-discount-preset-editor")?.classList.add("hidden");
        renderDiscountPresetsManager();
        if (window.showToast) window.showToast(`บันทึกส่วนลด "${name}" เรียบร้อยแล้ว`, "success", 1800);
    });

    // Trigger quick preset list whenever cashier clicks "แก้ไข" discount button
    document.getElementById("btn-discount-modal")?.addEventListener("click", renderQuickDiscountPresetsInModal);

    // Trigger modal-discount open handler below
    // ----------------------------------------------------------------------
    // 8. SETTINGS VIEW & SIDEBAR CONTROLLER
    // ----------------------------------------------------------------------
    const settingsNavBtns = document.querySelectorAll(".settings-nav-btn[data-settings-tab]");
    const settingsPanels = document.querySelectorAll(".settings-panel");

    settingsNavBtns.forEach(btn => {
        btn.addEventListener("click", () => {
            const targetPanelId = btn.getAttribute("data-settings-tab");
            if (!targetPanelId) return;

            if (!isBackOfficeUnlocked() && !FRONT_ALLOWED_SETTINGS_TABS.has(targetPanelId)) {
                openPinLoginModal({
                    title: "🔐 ปลดล็อกการตั้งค่าหลังบ้าน",
                    subtitle: "กรุณากรอก PIN เจ้าของร้าน (4 หลัก) เพื่อเข้าถึงเมนูนี้",
                    requireOwner: true,
                    onSuccess: () => btn.click()
                });
                return;
            }

            // Always query live DOM so no stale dual-active tabs remain
            document.querySelectorAll(".settings-nav-btn").forEach(b => b.classList.remove("active"));
            document.querySelectorAll(".settings-panel").forEach(p => {
                p.classList.add("hidden");
                p.classList.remove("active");
            });

            btn.classList.add("active");
            const targetPanel = document.getElementById(targetPanelId);
            if (targetPanel) {
                targetPanel.classList.remove("hidden");
                targetPanel.classList.add("active");
            }

            if (targetPanelId === "panel-payment") {
                renderSettingsView();
            } else if (targetPanelId === "panel-inventory") {
                renderInventoryView();
            } else if (targetPanelId === "panel-options") {
                renderProductOptionsView();
            } else if (targetPanelId === "panel-receipt") {
                updateReceiptLivePreview();
            } else if (targetPanelId === "panel-history") {
                renderHistoryView();
            } else if (targetPanelId === "panel-settlement") {
                renderSettlementView();
            } else if (targetPanelId === "panel-bank-accounts") {
                renderShopBankAccountsView();
            } else if (targetPanelId === "panel-users") {
                renderUsersView();
            } else if (targetPanelId === "panel-members") {
                renderMembersView();
            } else if (targetPanelId === "panel-roster" && window.staffRosterManager) {
                window.staffRosterManager.render();
            } else if (targetPanelId === "panel-staff" && window.staffManager) {
                window.staffManager.render();
            }
            refreshIcons();
        });
    });

    function updateReceiptLivePreview() {
        const name = (document.getElementById("set-shop-name")?.value || "").trim();
        const branch = (document.getElementById("set-shop-branch")?.value || "").trim();
        const phone = (document.getElementById("set-shop-phone")?.value || "").trim();
        const taxId = (document.getElementById("set-shop-taxid")?.value || "").trim();
        const footer = (document.getElementById("set-shop-receipt-footer")?.value || "").trim();
        const paperSize = document.getElementById("set-receipt-paper-size")?.value || "80mm";

        const prevName = document.getElementById("prev-shop-name");
        const prevBranch = document.getElementById("prev-shop-branch");
        const prevPhone = document.getElementById("prev-shop-phone");
        const prevTaxId = document.getElementById("prev-shop-taxid");
        const prevFooter = document.getElementById("prev-shop-footer");
        const livePreview = document.getElementById("receipt-live-preview");

        if (livePreview) {
            if (paperSize === "58mm") {
                livePreview.style.maxWidth = "260px";
                livePreview.style.fontSize = "11px";
            } else {
                livePreview.style.maxWidth = "340px";
                livePreview.style.fontSize = "";
            }
        }

        if (prevName) {
            if (name) {
                prevName.textContent = name;
                prevName.style.display = "";
            } else {
                prevName.textContent = "";
                prevName.style.display = "none";
            }
        }
        if (prevBranch) {
            if (branch) {
                // Do NOT prepend "สาขา: " - display what was entered directly
                prevBranch.textContent = branch;
                prevBranch.style.display = "";
            } else {
                prevBranch.textContent = "";
                prevBranch.style.display = "none";
            }
        }
        if (prevPhone) {
            if (phone) {
                prevPhone.textContent = `โทร: ${phone}`;
                prevPhone.style.display = "";
            } else {
                prevPhone.textContent = "";
                prevPhone.style.display = "none";
            }
        }
        if (prevTaxId) {
            if (taxId) {
                prevTaxId.textContent = `Tax ID: ${taxId}`;
                prevTaxId.style.display = "";
            } else {
                prevTaxId.textContent = "";
                prevTaxId.style.display = "none";
            }
        }
        if (prevFooter) {
            if (footer) {
                prevFooter.textContent = footer;
                prevFooter.style.display = "";
            } else {
                prevFooter.textContent = "";
                prevFooter.style.display = "none";
            }
        }

        // Top Header Logo Preview
        const topLogo = store.shopInfo.receiptHeaderLogo;
        const topLogoWidth = store.shopInfo.receiptHeaderLogoWidth || 50;
        const prevLogoCont = document.getElementById("prev-logo-container");
        const prevLogoImg = document.getElementById("prev-receipt-top-logo");
        if (prevLogoCont && prevLogoImg) {
            if (topLogo) {
                prevLogoImg.src = topLogo;
                prevLogoImg.style.width = `${topLogoWidth}%`;
                prevLogoCont.classList.remove("hidden");
            } else {
                prevLogoImg.src = "";
                prevLogoCont.classList.add("hidden");
            }
        }

        // Bottom Footer Image Preview
        const bottomImg = store.shopInfo.receiptFooterImage;
        const bottomImgWidth = store.shopInfo.receiptFooterImageWidth || 50;
        const prevFooterCont = document.getElementById("prev-footer-img-container");
        const prevFooterImg = document.getElementById("prev-receipt-bottom-img");
        if (prevFooterCont && prevFooterImg) {
            if (bottomImg) {
                prevFooterImg.src = bottomImg;
                prevFooterImg.style.width = `${bottomImgWidth}%`;
                prevFooterCont.classList.remove("hidden");
            } else {
                prevFooterImg.src = "";
                prevFooterCont.classList.add("hidden");
            }
        }

        updateStickerLivePreview();
    }

    function updateStickerLivePreview() {
        const preview = document.getElementById("live-sticker-preview");
        if (!preview) return;

        const shopName = document.getElementById("set-shop-name")?.value || store.shopInfo.name || "Smart POS";
        const showShop = document.getElementById("stk-opt-shop-name")?.checked !== false;
        const showQueue = document.getElementById("stk-opt-queue")?.checked !== false;
        const showItemName = document.getElementById("stk-opt-item-name")?.checked !== false;
        const showOptions = document.getElementById("stk-opt-options")?.checked !== false;
        const showPrice = document.getElementById("stk-opt-price")?.checked !== false;
        const showDateTime = document.getElementById("stk-opt-datetime")?.checked !== false;
        const fontSize = document.getElementById("stk-font-size")?.value || "medium";
        const orientation = document.getElementById("stk-orientation")?.value || "landscape";

        const prevShopName = document.getElementById("prev-stk-shop-name");
        const prevQueue = document.getElementById("prev-stk-queue");
        const prevItemName = document.getElementById("prev-stk-item-name");
        const prevOptions = document.getElementById("prev-stk-options");
        const prevPrice = document.getElementById("prev-stk-price");
        const prevDateTime = document.getElementById("prev-stk-datetime");
        const headerRow = document.getElementById("stk-prev-header-row");
        const footerRow = document.getElementById("stk-prev-footer-row");

        if (prevShopName) {
            prevShopName.textContent = shopName;
            prevShopName.style.display = showShop ? "inline" : "none";
        }
        if (prevQueue) {
            prevQueue.style.display = showQueue ? "inline-block" : "none";
        }
        if (headerRow) {
            headerRow.style.display = (showShop || showQueue) ? "flex" : "none";
        }

        if (prevItemName) {
            prevItemName.style.display = showItemName ? "block" : "none";
            if (fontSize === "small") prevItemName.style.fontSize = "11px";
            else if (fontSize === "large") prevItemName.style.fontSize = "15px";
            else prevItemName.style.fontSize = "13px";
        }

        if (prevOptions) {
            prevOptions.style.display = showOptions ? "-webkit-box" : "none";
        }

        if (prevPrice) {
            prevPrice.style.display = showPrice ? "inline" : "none";
        }

        if (prevDateTime) {
            prevDateTime.style.display = showDateTime ? "inline" : "none";
        }

        if (footerRow) {
            footerRow.style.display = (showPrice || showDateTime) ? "flex" : "none";
        }

        if (orientation === "portrait") {
            preview.classList.add("portrait");
        } else {
            preview.classList.remove("portrait");
        }
    }

    async function scanPrinterUSB(target) {
        let portInput = document.getElementById(`printer-${target}-port-name`);
        let statusBadge = document.getElementById(`printer-${target}-status-badge`);

        if ('serial' in navigator) {
            try {
                const port = await navigator.serial.requestPort();
                const info = port.getInfo();
                const vid = info.usbVendorId ? info.usbVendorId.toString(16).toUpperCase() : 'COM';
                const pid = info.usbProductId ? info.usbProductId.toString(16).toUpperCase() : 'PORT';
                const portName = `USB Serial (VID: 0x${vid}, PID: 0x${pid})`;
                
                if (portInput) portInput.value = portName;
                if (statusBadge) {
                    statusBadge.className = "badge badge-success";
                    statusBadge.textContent = "เชื่อมต่อแล้ว";
                }

                if (target === 'receipt') {
                    if (!store.shopInfo.printerReceipt) store.shopInfo.printerReceipt = {};
                    store.shopInfo.printerReceipt.portName = portName;
                    store.shopInfo.printerReceipt.type = 'usb';
                } else if (target === 'order') {
                    if (!store.shopInfo.printerOrder) store.shopInfo.printerOrder = {};
                    store.shopInfo.printerOrder.portName = portName;
                    store.shopInfo.printerOrder.type = 'usb';
                } else if (target === 'sticker') {
                    if (!store.shopInfo.printerSticker) store.shopInfo.printerSticker = {};
                    store.shopInfo.printerSticker.portName = portName;
                    store.shopInfo.printerSticker.type = 'usb';
                }
                store.save();
                alert(`เชื่อมต่อพอร์ตสำเร็จ: ${portName}`);
                return;
            } catch (err) {
                if (err.name !== 'NotFoundError') {
                    console.warn("Serial scan error:", err);
                }
            }
        }

        if ('usb' in navigator) {
            try {
                const device = await navigator.usb.requestDevice({ filters: [] });
                const devName = device.productName || `USB Device (VID: 0x${device.vendorId.toString(16).toUpperCase()})`;
                if (portInput) portInput.value = devName;
                if (statusBadge) {
                    statusBadge.className = "badge badge-success";
                    statusBadge.textContent = "เชื่อมต่อแล้ว";
                }

                if (target === 'receipt') {
                    if (!store.shopInfo.printerReceipt) store.shopInfo.printerReceipt = {};
                    store.shopInfo.printerReceipt.portName = devName;
                    store.shopInfo.printerReceipt.type = 'usb';
                } else if (target === 'order') {
                    if (!store.shopInfo.printerOrder) store.shopInfo.printerOrder = {};
                    store.shopInfo.printerOrder.portName = devName;
                    store.shopInfo.printerOrder.type = 'usb';
                } else if (target === 'sticker') {
                    if (!store.shopInfo.printerSticker) store.shopInfo.printerSticker = {};
                    store.shopInfo.printerSticker.portName = devName;
                    store.shopInfo.printerSticker.type = 'usb';
                }
                store.save();
                alert(`เชื่อมต่ออุปกรณ์ USB สำเร็จ: ${devName}`);
                return;
            } catch (err) {
                if (err.name !== 'NotFoundError') {
                    console.warn("WebUSB scan error:", err);
                }
            }
        }

        alert("ระบบพร้อมใช้งานผ่านไดรเวอร์ Windows (หากต้องการสแกนพอร์ต USB ตรง กรุณาเปิดผ่าน Google Chrome หรือ Microsoft Edge)");
    }

    function printOrderStickers(order) {
        if (!order || !order.items || order.items.length === 0) {
            alert("ไม่มีรายการสินค้าสำหรับพิมพ์สติกเกอร์");
            return;
        }

        const stickerArea = document.getElementById("printable-sticker-area");
        if (!stickerArea) return;

        const layout = store.shopInfo.printerSticker?.layout || {
            showShopName: true,
            showOrderNo: true,
            showItemName: true,
            showOptions: true,
            showPrice: true,
            showDateTime: true,
            fontSize: "medium"
        };
        const orientation = store.shopInfo.printerSticker?.orientation || "landscape";
        const shopName = store.shopInfo.name || "Smart POS";
        const dateStr = new Date(order.timestamp || Date.now()).toLocaleTimeString("th-TH", { hour: '2-digit', minute: '2-digit' });
        const queueStr = order.id ? (order.id.slice(-4)) : "#01";
        const orderTypeLabel = order.orderType === "dine-in" ? "ทานที่ร้าน" : "กลับบ้าน";

        const stickersHtml = [];
        const validItems = (order.items || []).filter(item => !item.isDeleted);

        validItems.forEach((item) => {
            const qty = item.qty || 1;
            let optionsText = "";
            if (item.selectedOptions && item.selectedOptions.length > 0) {
                optionsText = item.selectedOptions.map(opt => {
                    const extraStr = opt.priceExtra ? ` (+${opt.priceExtra}฿)` : '';
                    return `• ${opt.choiceName}${extraStr}`;
                }).join(", ");
            }

            const itemFontSize = layout.fontSize === "small" ? "10px" : (layout.fontSize === "large" ? "13px" : "11px");
            const unitPrice = item.total ? (item.total / qty) : item.price;

            // 1 Sticker per order item / cup
            for (let q = 1; q <= qty; q++) {
                stickersHtml.push(`
                    <div class="sticker-print-page ${orientation === 'portrait' ? 'portrait' : ''}">
                        <div style="display: ${layout.showShopName || layout.showOrderNo ? 'flex' : 'none'}; justify-content: space-between; align-items: center; border-bottom: 1px solid #000; padding-bottom: 1px; margin-bottom: 1px; font-size: 9px; font-weight: bold;">
                            <span style="display: ${layout.showShopName ? 'inline' : 'none'}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 70%;">${shopName}</span>
                            <span style="display: ${layout.showOrderNo ? 'inline' : 'none'}; background: #000; color: #fff; padding: 0 2px; border-radius: 2px;">#${queueStr} (${q}/${qty})</span>
                        </div>
                        <div style="flex: 1; display: flex; flex-direction: column; justify-content: center; min-height: 0;">
                            <div style="display: ${layout.showItemName ? 'block' : 'none'}; font-size: ${itemFontSize}; font-weight: bold; line-height: 1.1; margin-bottom: 1px;">
                                ${item.name}
                            </div>
                            ${optionsText && layout.showOptions ? `<div style="font-size: 8px; color: #222; font-style: italic; line-height: 1.1;">${optionsText}</div>` : ''}
                        </div>
                        <div style="display: ${layout.showPrice || layout.showDateTime ? 'flex' : 'none'}; justify-content: space-between; align-items: flex-end; font-size: 8px; border-top: 1px dashed #444; padding-top: 1px; margin-top: 1px;">
                            <span style="display: ${layout.showDateTime ? 'inline' : 'none'};">${dateStr} (${orderTypeLabel})</span>
                            <span style="display: ${layout.showPrice ? 'inline' : 'none'}; font-weight: bold; font-size: 9px;">฿${unitPrice.toLocaleString()}</span>
                        </div>
                    </div>
                `);
            }
        });

        if (stickersHtml.length === 0) {
            alert("ไม่มีรายการสำหรับพิมพ์สติกเกอร์");
            return;
        }

        stickerArea.innerHTML = stickersHtml.join("");
        document.body.classList.add("printing-stickers");

        window.print();

        setTimeout(() => {
            document.body.classList.remove("printing-stickers");
            stickerArea.innerHTML = "";
        }, 1000);
    }

    ["set-shop-name", "set-shop-branch", "set-shop-phone", "set-shop-taxid", "set-shop-receipt-footer", "set-receipt-paper-size"].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener("input", updateReceiptLivePreview);
            el.addEventListener("change", updateReceiptLivePreview);
        }
    });

    // Sticker Layout Inputs Live Preview Listeners
    ["stk-opt-shop-name", "stk-opt-queue", "stk-opt-item-name", "stk-opt-options", "stk-opt-price", "stk-opt-datetime"].forEach(id => {
        document.getElementById(id)?.addEventListener("change", updateStickerLivePreview);
    });
    ["stk-font-size", "stk-orientation"].forEach(id => {
        document.getElementById(id)?.addEventListener("change", updateStickerLivePreview);
    });

    // Top Logo & Bottom Image Handlers
    document.getElementById("set-receipt-logo-top")?.addEventListener("change", (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (evt) => {
            store.shopInfo.receiptHeaderLogo = evt.target.result;
            updateReceiptLivePreview();
        };
        reader.readAsDataURL(file);
    });

    document.getElementById("set-receipt-logo-top-width")?.addEventListener("input", (e) => {
        const w = e.target.value;
        store.shopInfo.receiptHeaderLogoWidth = parseInt(w, 10);
        const valEl = document.getElementById("val-logo-top-width");
        if (valEl) valEl.textContent = `${w}%`;
        const img = document.getElementById("prev-receipt-top-logo");
        if (img) img.style.width = `${w}%`;
    });

    document.getElementById("btn-clear-logo-top")?.addEventListener("click", () => {
        store.shopInfo.receiptHeaderLogo = null;
        const input = document.getElementById("set-receipt-logo-top");
        if (input) input.value = "";
        updateReceiptLivePreview();
    });

    document.getElementById("set-receipt-img-bottom")?.addEventListener("change", (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (evt) => {
            store.shopInfo.receiptFooterImage = evt.target.result;
            updateReceiptLivePreview();
        };
        reader.readAsDataURL(file);
    });

    document.getElementById("set-receipt-img-bottom-width")?.addEventListener("input", (e) => {
        const w = e.target.value;
        store.shopInfo.receiptFooterImageWidth = parseInt(w, 10);
        const valEl = document.getElementById("val-img-bottom-width");
        if (valEl) valEl.textContent = `${w}%`;
        const img = document.getElementById("prev-receipt-bottom-img");
        if (img) img.style.width = `${w}%`;
    });

    document.getElementById("btn-clear-img-bottom")?.addEventListener("click", () => {
        store.shopInfo.receiptFooterImage = null;
        const input = document.getElementById("set-receipt-img-bottom");
        if (input) input.value = "";
        updateReceiptLivePreview();
    });

    // Scanner Buttons
    document.getElementById("btn-scan-receipt-usb")?.addEventListener("click", () => scanPrinterUSB("receipt"));
    document.getElementById("btn-scan-order-usb")?.addEventListener("click", () => scanPrinterUSB("order"));
    document.getElementById("btn-scan-sticker-usb")?.addEventListener("click", () => scanPrinterUSB("sticker"));

    // Test Print Buttons
    document.getElementById("btn-test-print-receipt")?.addEventListener("click", () => {
        const testOrder = {
            id: "TEST-" + Math.floor(1000 + Math.random() * 9000),
            timestamp: new Date().toISOString(),
            orderType: "dine-in",
            items: [
                { id: "test_1", name: "อเมริกาโน่ร้อน (ทดสอบ)", qty: 1, price: 55, total: 55 },
                { id: "test_2", name: "ชาไทยเย็น (ทดสอบ)", qty: 2, price: 60, total: 120, selectedOptions: [{ choiceName: "หวาน 50%" }] }
            ],
            totals: { subtotal: 175, discountAmount: 0, vatAmount: 12.25, vatRate: 7, grandTotal: 187.25 },
            payment: { method: "cash", tendered: 200, change: 12.75 },
            shopSnapshot: { ...store.shopInfo }
        };
        openReceiptModal(testOrder, "receipt");
    });

    document.getElementById("btn-test-print-order")?.addEventListener("click", () => {
        const testOrder = {
            id: "ORD-" + Math.floor(1000 + Math.random() * 9000),
            timestamp: new Date().toISOString(),
            orderType: "dine-in",
            items: [
                { id: "test_1", name: "เอสเพรสโซ่ร้อน", qty: 1, price: 50, total: 50 },
                { id: "test_2", name: "มัทฉะลาเต้เย็น", qty: 2, price: 75, total: 150, selectedOptions: [{ choiceName: "เพิ่มหวาน" }] }
            ],
            totals: { subtotal: 200, grandTotal: 200, totalItemCount: 3 },
            shopSnapshot: { ...store.shopInfo }
        };
        openReceiptModal(testOrder, "order");
    });

    document.getElementById("btn-test-print-sticker")?.addEventListener("click", () => {
        const testOrder = {
            id: "STK-" + Math.floor(1000 + Math.random() * 9000),
            timestamp: new Date().toISOString(),
            orderType: "takeaway",
            items: [
                { id: "test_1", name: "ชาไทยเย็น (ทดสอบ)", qty: 1, price: 60, selectedOptions: [{ choiceName: "หวานน้อย 50%" }, { choiceName: "เพิ่มช็อต", priceExtra: 15 }] }
            ]
        };
        printOrderStickers(testOrder);
    });

    function renderSettingsView() {
        const shop = store.shopInfo;
        
        // System & Cash Float Settings
        const floatInput = document.getElementById("set-cash-float-initial");
        if (floatInput) floatInput.value = shop.cashFloatInitial !== undefined ? shop.cashFloatInitial : 0;

        // Document Form URL Setting
        const docFormUrlInput = document.getElementById("set-doc-form-url");
        const btnTestDocForm = document.getElementById("btn-test-doc-form-url");
        const currentDocUrl = shop.docFormUrl || localStorage.getItem("pos_doc_form_url") || "";
        if (docFormUrlInput) {
            docFormUrlInput.value = currentDocUrl;
        }
        if (btnTestDocForm) {
            if (currentDocUrl) {
                btnTestDocForm.href = currentDocUrl;
                btnTestDocForm.classList.remove("hidden");
            } else {
                btnTestDocForm.classList.add("hidden");
            }
        }
        
        // Inventory Settings
        const lowStockInput = document.getElementById("set-low-stock-limit");
        if (lowStockInput) lowStockInput.value = shop.lowStockLimit !== undefined ? shop.lowStockLimit : 5;
        const autoDeductCb = document.getElementById("set-auto-deduct-stock");
        if (autoDeductCb) autoDeductCb.checked = shop.autoDeductStock !== false;

        // Sales History Settings
        const showDailyCb = document.getElementById("set-show-daily-summary");
        if (showDailyCb) showDailyCb.checked = shop.showDailySummary !== false;

        // Shop Profile & Receipt Settings
        document.getElementById("set-shop-name").value = shop.name || "";
        document.getElementById("set-shop-branch").value = shop.branch || "";
        document.getElementById("set-shop-phone").value = shop.phone || "";
        document.getElementById("set-shop-taxid").value = shop.taxId || "";
        document.getElementById("set-shop-receipt-footer").value = shop.receiptFooter || "";
        const paperSizeSelect = document.getElementById("set-receipt-paper-size");
        if (paperSizeSelect) paperSizeSelect.value = shop.receiptPaperSize || "80mm";
        const androidPrintSelect = document.getElementById("set-android-print-mode");
        if (androidPrintSelect) androidPrintSelect.value = shop.androidPrintMode || "standard";

        const topWidthInput = document.getElementById("set-receipt-logo-top-width");
        if (topWidthInput) topWidthInput.value = shop.receiptHeaderLogoWidth || 50;
        const valTopLogo = document.getElementById("val-logo-top-width");
        if (valTopLogo) valTopLogo.textContent = `${shop.receiptHeaderLogoWidth || 50}%`;

        const bottomWidthInput = document.getElementById("set-receipt-img-bottom-width");
        if (bottomWidthInput) bottomWidthInput.value = shop.receiptFooterImageWidth || 50;
        const valBottomImg = document.getElementById("val-img-bottom-width");
        if (valBottomImg) valBottomImg.textContent = `${shop.receiptFooterImageWidth || 50}%`;

        // Dual printer controls
        const pRecType = document.getElementById("printer-receipt-type");
        if (pRecType) pRecType.value = shop.printerReceipt?.type || "system";
        const pRecPort = document.getElementById("printer-receipt-port-name");
        if (pRecPort) pRecPort.value = shop.printerReceipt?.portName || "ไดรเวอร์ระบบ Windows (Default)";

        const pOrdType = document.getElementById("printer-order-type");
        if (pOrdType) pOrdType.value = shop.printerOrder?.type || "system";
        const pOrdPort = document.getElementById("printer-order-port-name");
        if (pOrdPort) pOrdPort.value = shop.printerOrder?.portName || "ไดรเวอร์ระบบ Windows (Default)";
        const pOrdMode = document.getElementById("set-order-print-mode");
        if (pOrdMode) pOrdMode.value = shop.printerOrder?.mode || "combined";

        // Sticker printer controls
        const pStkPort = document.getElementById("printer-sticker-port-name");
        if (pStkPort) pStkPort.value = shop.printerSticker?.portName || "Xprinter XP-350B (System Driver)";

        const stkLayout = shop.printerSticker?.layout;
        const setChecked = (id, val) => { const el = document.getElementById(id); if (el) el.checked = val !== false; };
        setChecked("stk-opt-shop-name", stkLayout?.showShopName);
        setChecked("stk-opt-queue", stkLayout?.showOrderNo);
        setChecked("stk-opt-item-name", stkLayout?.showItemName);
        setChecked("stk-opt-options", stkLayout?.showOptions);
        setChecked("stk-opt-price", stkLayout?.showPrice);
        setChecked("stk-opt-datetime", stkLayout?.showDateTime);

        const stkFontSize = document.getElementById("stk-font-size");
        if (stkFontSize) stkFontSize.value = stkLayout?.fontSize || "medium";
        const stkOrient = document.getElementById("stk-orientation");
        if (stkOrient) stkOrient.value = shop.printerSticker?.orientation || "landscape";

        updateReceiptLivePreview();
        updateStickerLivePreview();

        // Payment Settings
        document.getElementById("set-promptpay-id").value = shop.promptPay || "";
        const setPpNameEl = document.getElementById("set-promptpay-name");
        if (setPpNameEl) setPpNameEl.value = shop.promptPayName || "";
        
        const vatEnabledCb = document.getElementById("set-vat-enabled");
        const vatRateInput = document.getElementById("set-vat-rate");
        if (vatEnabledCb && vatRateInput) {
            const isVatOn = shop.vatEnabled !== false;
            vatEnabledCb.checked = isVatOn;
            vatRateInput.disabled = !isVatOn;
            vatRateInput.value = shop.vatRate !== undefined ? shop.vatRate : 7;
        }

        renderSettingsPaymentMethods();
        renderProductOptionsView();

        // Order Sequence Settings (AA-XXXXXX)
        const orderSeqInput = document.getElementById("setting-order-sequence");
        if (orderSeqInput && store.getOrderSequence) {
            orderSeqInput.value = store.getOrderSequence();
        }

        // Google Drive & Sheets Sync Settings
        const googleUrlInput = document.getElementById("set-google-script-url");
        if (googleUrlInput && window.posGoogleSync) {
            googleUrlInput.value = window.posGoogleSync.getScriptUrl();
        }
        const scannerUrlInput = document.getElementById("set-mobile-scanner-url");
        if (scannerUrlInput && window.posGoogleSync) {
            scannerUrlInput.value = window.posGoogleSync.getScannerUrl ? window.posGoogleSync.getScannerUrl() : window.posGoogleSync.getScriptUrl();
        }
        const googleAutoSyncCb = document.getElementById("set-google-auto-sync");
        if (googleAutoSyncCb && window.posGoogleSync) {
            googleAutoSyncCb.checked = window.posGoogleSync.autoSyncSales;
        }
    }

    // Toggle VAT % Input when Checkbox changes
    const setVatEnabledCb = document.getElementById("set-vat-enabled");
    const setVatRateInput = document.getElementById("set-vat-rate");
    if (setVatEnabledCb && setVatRateInput) {
        setVatEnabledCb.addEventListener("change", (e) => {
            setVatRateInput.disabled = !e.target.checked;
        });
    }

    function renderSettingsPaymentMethods() {
        const container = document.getElementById("settings-payment-methods-list");
        if (!container) return;
        container.innerHTML = "";

        const methods = store.shopInfo.paymentMethods || [];
        methods.forEach((m) => {
            const isDeliv = isDeliveryPaymentMethodObj(m);
            const item = document.createElement("div");
            item.className = "paymethod-item";
            item.innerHTML = `
                <div class="paymethod-item-title">
                    <i data-lucide="${isDeliv ? 'bike' : (m.icon || 'wallet')}"></i>
                    <span>${m.name}</span>
                    ${isDeliv ? `<span style="font-size:0.72rem; font-weight:700; padding:1px 8px; border-radius:999px; background:#e8edff; color:#364fc7; border:1px solid #c5d1fa;">🛵 Delivery Agency</span>` : ''}
                </div>
                <div style="display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap;">
                    ${!m.isSystem ? `
                    <label class="checkbox-label" style="display: flex; align-items: center; gap: 0.35rem; cursor: pointer; font-size: 0.82rem; color: #364fc7; font-weight: 600;">
                        <input type="checkbox" class="paymethod-delivery-toggle" data-id="${m.id}" ${isDeliv ? "checked" : ""}>
                        <span>Delivery Agency</span>
                    </label>
                    ` : ''}
                    <label class="checkbox-label" style="display: flex; align-items: center; gap: 0.35rem; cursor: pointer; font-size: 0.85rem;">
                        <input type="checkbox" class="paymethod-toggle" data-id="${m.id}" ${m.enabled !== false ? "checked" : ""}>
                        <span>เปิดใช้งาน</span>
                    </label>
                    ${!m.isSystem ? `<button type="button" class="icon-btn-sm text-danger btn-delete-paymethod" data-id="${m.id}" title="ลบช่องทาง"><i data-lucide="trash-2"></i></button>` : ''}
                </div>
            `;
            container.appendChild(item);
        });

        if (window.lucide) lucide.createIcons();

        // Bind Delivery Agency toggles
        container.querySelectorAll(".paymethod-delivery-toggle").forEach(cb => {
            cb.addEventListener("change", (e) => {
                const id = e.target.getAttribute("data-id");
                const targetMethod = store.shopInfo.paymentMethods.find(pm => pm.id === id);
                if (targetMethod) {
                    targetMethod.isDeliveryAgency = Boolean(e.target.checked);
                    targetMethod.icon = targetMethod.isDeliveryAgency ? "bike" : "wallet";
                    store.save();
                    renderSettingsPaymentMethods();
                    renderPaymentMethodTabs();
                }
            });
        });

        // Bind toggles
        container.querySelectorAll(".paymethod-toggle").forEach(cb => {
            cb.addEventListener("change", (e) => {
                const id = e.target.getAttribute("data-id");
                const targetMethod = store.shopInfo.paymentMethods.find(pm => pm.id === id);
                if (targetMethod) {
                    targetMethod.enabled = e.target.checked;
                    store.save();
                    renderPaymentMethodTabs();
                }
            });
        });

        // Bind deletes
        container.querySelectorAll(".btn-delete-paymethod").forEach(btn => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-id");
                store.shopInfo.paymentMethods = store.shopInfo.paymentMethods.filter(pm => pm.id !== id);
                store.save();
                renderSettingsPaymentMethods();
                renderPaymentMethodTabs();
            });
        });
    }

    // Add Custom / Delivery Agency Payment Method Form Submit
    function addCustomPaymentMethod(name, isDeliveryAgency = false) {
        const cleanName = String(name || "").trim();
        if (!cleanName) return;
        if (!store.shopInfo.paymentMethods) store.shopInfo.paymentMethods = [];
        const exists = store.shopInfo.paymentMethods.find(pm => String(pm.name || "").toLowerCase() === cleanName.toLowerCase());
        if (exists) {
            exists.enabled = true;
            if (isDeliveryAgency) {
                exists.isDeliveryAgency = true;
                exists.icon = "bike";
            }
        } else {
            store.shopInfo.paymentMethods.push({
                id: "custom_" + Date.now() + "_" + Math.floor(Math.random() * 100),
                name: cleanName,
                icon: isDeliveryAgency ? "bike" : "wallet",
                category: isDeliveryAgency ? "delivery" : "custom",
                isDeliveryAgency: Boolean(isDeliveryAgency),
                enabled: true,
                isSystem: false
            });
        }
        store.save();
        renderSettingsPaymentMethods();
        renderPaymentMethodTabs();
    }

    document.getElementById("form-add-payment-method")?.addEventListener("submit", (e) => {
        e.preventDefault();
        const nameInput = document.getElementById("new-paymethod-name");
        const deliveryChk = document.getElementById("new-paymethod-is-delivery");
        const name = nameInput ? nameInput.value.trim() : "";
        if (!name) return;
        addCustomPaymentMethod(name, Boolean(deliveryChk && deliveryChk.checked));
        if (nameInput) nameInput.value = "";
        if (deliveryChk) deliveryChk.checked = false;
    });

    document.querySelectorAll(".btn-quick-add-delivery").forEach(btn => {
        btn.addEventListener("click", () => {
            const dName = btn.getAttribute("data-delivery-name");
            if (dName) {
                addCustomPaymentMethod(dName, true);
                if (typeof showToast === "function") showToast(`🛵 เพิ่มช่องทาง Delivery "${dName}" เรียบร้อย`, "success");
            }
        });
    });

    // Backup JSON Export
    document.getElementById("btn-export-backup")?.addEventListener("click", () => {
        const backupData = {
            shopInfo: store.shopInfo,
            categories: store.categories,
            products: store.products,
            orders: store.orders,
            heldBills: store.heldBills,
            currentPreset: store.currentPreset,
            theme: store.theme,
            exportedAt: new Date().toISOString()
        };
        const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(backupData, null, 2));
        const dlAnchor = document.createElement("a");
        dlAnchor.setAttribute("href", dataStr);
        dlAnchor.setAttribute("download", `POS_Backup_${new Date().toISOString().slice(0, 10)}.json`);
        document.body.appendChild(dlAnchor);
        dlAnchor.click();
        dlAnchor.remove();
    });

    // Restore JSON Import
    document.getElementById("input-restore-backup")?.addEventListener("change", (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const parsed = JSON.parse(event.target.result);
                if (store.restoreData(parsed)) {
                    alert("นำเข้าข้อมูลเรียบร้อยแล้ว");
                    renderAllViews();
                } else {
                    alert("ไฟล์สำรองข้อมูลไม่ถูกต้อง");
                }
            } catch (err) {
                alert("เกิดข้อผิดพลาดในการอ่านไฟล์ JSON: " + err.message);
            }
        };
        reader.readAsText(file);
    });

    // Factory Reset Button
    document.getElementById("btn-reset-factory")?.addEventListener("click", () => {
        if (confirm("คุณแน่ใจหรือไม่ว่าต้องการรีเซ็ตคืนค่าเริ่มต้นโรงงาน? ข้อมูลสินค้าและประวัติการขายทั้งหมดจะถูกลบ!")) {
            store.resetFactoryDefaults();
            renderAllViews();
            alert("รีเซ็ตคืนค่าเริ่มต้นเรียบร้อยแล้ว");
        }
    });

    // Theme Switchers
    document.getElementById("theme-btn-light")?.addEventListener("click", () => {
        store.theme = "light";
        document.body.className = "theme-light";
        store.save();
    });

    document.getElementById("theme-btn-dark")?.addEventListener("click", () => {
        store.theme = "dark";
        document.body.className = "theme-dark";
        store.save();
    });

    // Order Sequence Controls
    document.getElementById("btn-save-order-sequence")?.addEventListener("click", () => {
        const input = document.getElementById("setting-order-sequence");
        const val = input ? parseInt(input.value, 10) : 0;
        if (isNaN(val) || val < 0) {
            if (window.showToast) window.showToast("กรุณาระบุตัวเลขลำดับ 0 ถึง 999999", "warning");
            return;
        }
        const savedSeq = store.setOrderSequence(val);
        if (input) input.value = savedSeq;
        if (window.showToast) window.showToast(`บันทึกลำดับเลขออเดอร์ถัดไปเป็น #${String(savedSeq).padStart(6, '0')} สำเร็จ ✅`, "success");
    });

    document.getElementById("btn-reset-order-sequence")?.addEventListener("click", () => {
        if (confirm("คุณต้องการรีเซ็ตลำดับเลขออเดอร์กลับเป็น 000000 ใช่หรือไม่?\n(บิลถัดไปจะเริ่มจาก AA-000000)")) {
            const savedSeq = store.resetOrderSequence(0);
            const input = document.getElementById("setting-order-sequence");
            if (input) input.value = savedSeq;
            if (window.showToast) window.showToast("รีเซ็ตลำดับเลขออเดอร์กลับเป็น #000000 สำเร็จ ✅", "success");
        }
    });

    // Document Form URL Setting
    const updateDocFormTestBtn = () => {
        const url = (document.getElementById("set-doc-form-url")?.value || "").trim();
        const testBtn = document.getElementById("btn-test-doc-form-url");
        if (testBtn) {
            if (url) {
                testBtn.href = url;
                testBtn.classList.remove("hidden");
            } else {
                testBtn.classList.add("hidden");
            }
        }
    };

    document.getElementById("set-doc-form-url")?.addEventListener("input", updateDocFormTestBtn);

    document.getElementById("btn-save-doc-form-url")?.addEventListener("click", () => {
        const url = (document.getElementById("set-doc-form-url")?.value || "").trim();
        store.shopInfo.docFormUrl = url;
        localStorage.setItem("pos_doc_form_url", url);
        store.save();
        updateDocFormTestBtn();
        if (window.showToast) window.showToast("บันทึกลิงก์แบบฟอร์มเอกสารเรียบร้อยแล้ว", "success");
        else alert("บันทึกลิงก์แบบฟอร์มเอกสารเรียบร้อยแล้ว");
    });

    // Save Google Script Config Button
    document.getElementById("btn-save-google-config")?.addEventListener("click", () => {
        const url = (document.getElementById("set-google-script-url")?.value || "").trim();
        const scannerUrl = (document.getElementById("set-mobile-scanner-url")?.value || "").trim();
        const autoSync = document.getElementById("set-google-auto-sync")?.checked || false;

        if (window.posGoogleSync) {
            // If user pasted a /dev link into the main database URL box, automatically move it to scannerUrl and restore /exec for Google Sheets
            if (/\/dev(\?.*)?$/i.test(url)) {
                window.posGoogleSync.setScannerUrl(url);
                window.posGoogleSync.setScriptUrl(window.posGoogleSync.defaultExecUrl);
                const dbInput = document.getElementById("set-google-script-url");
                const scInput = document.getElementById("set-mobile-scanner-url");
                if (dbInput) dbInput.value = window.posGoogleSync.getScriptUrl();
                if (scInput) scInput.value = window.posGoogleSync.getScannerUrl();
                window.posGoogleSync.setAutoSync(autoSync);
                if (window.showToast) window.showToast("ตรวจพบลิงก์ /dev: ระบบย้ายไปที่ลิงก์สแกนมือถือและคงลิงก์ /exec สำหรับเชื่อมต่อ Google Sheets ให้อัตโนมัติ ✅", "success", 5000);
                return;
            }
            window.posGoogleSync.setScriptUrl(url);
            if (scannerUrl && window.posGoogleSync.setScannerUrl) {
                window.posGoogleSync.setScannerUrl(scannerUrl);
            }
            window.posGoogleSync.setAutoSync(autoSync);
            if (window.showToast) window.showToast("บันทึกการตั้งค่า Google Sheets & ลิงก์สแกนมือถือเรียบร้อยแล้ว ✅", "success");
            else alert("บันทึกการตั้งค่า Google เรียบร้อยแล้ว");
        }
    });

    // Quick-restore & switch buttons in System Settings
    document.getElementById("btn-restore-default-exec-url")?.addEventListener("click", () => {
        if (!window.posGoogleSync) return;
        const execUrl = window.posGoogleSync.defaultExecUrl;
        window.posGoogleSync.setScriptUrl(execUrl);
        const dbInput = document.getElementById("set-google-script-url");
        if (dbInput) dbInput.value = execUrl;
        if (window.showToast) window.showToast("คืนค่าลิงก์ฐานข้อมูล Google Sheets (/exec) เรียบร้อยแล้ว ✅", "success");
    });

    document.getElementById("btn-set-scanner-dev-url")?.addEventListener("click", () => {
        if (!window.posGoogleSync) return;
        const devUrl = window.posGoogleSync.defaultDevScannerUrl;
        window.posGoogleSync.setScannerUrl(devUrl);
        const scInput = document.getElementById("set-mobile-scanner-url");
        if (scInput) scInput.value = devUrl;
        if (window.showToast) window.showToast("ตั้งค่าลิงก์ QR สแกนมือถือเป็นเวอร์ชันล่าสุด (/dev) เรียบร้อยแล้ว 🚀", "success");
    });

    document.getElementById("btn-set-scanner-exec-url")?.addEventListener("click", () => {
        if (!window.posGoogleSync) return;
        const execUrl = window.posGoogleSync.getScriptUrl() || window.posGoogleSync.defaultExecUrl;
        window.posGoogleSync.setScannerUrl(execUrl);
        const scInput = document.getElementById("set-mobile-scanner-url");
        if (scInput) scInput.value = execUrl;
        if (window.showToast) window.showToast("ตั้งค่าลิงก์ QR สแกนมือถือเป็นลิงก์ Production (/exec) เรียบร้อยแล้ว ☁️", "info");
    });

    // Check Destination Button (System Settings)
    document.getElementById("btn-check-system-google-destination")?.addEventListener("click", () => {
        if (window.posGoogleSync) {
            window.posGoogleSync.showDestinationModal();
        }
    });

    // Recheck Destination Button (Inside Modal)
    document.getElementById("btn-recheck-destination")?.addEventListener("click", () => {
        if (window.posGoogleSync) {
            window.posGoogleSync.showDestinationModal();
        }
    });

    // Copy Sheet Name Button (Inside Modal)
    document.getElementById("btn-dest-copy-sheet-name")?.addEventListener("click", () => {
        const text = "ใบเสร็จและใบกำกับภาษี";
        navigator.clipboard.writeText(text);
        if (window.showToast) window.showToast(`คัดลอกชื่อชีต "${text}" แล้ว`, "success");
    });

    // Upload All Data to Google Drive & Sheets Button
    document.getElementById("btn-sync-to-google")?.addEventListener("click", async () => {
        if (!window.posGoogleSync || !window.posGoogleSync.isConfigured()) {
            alert("กรุณาระบุ Google Apps Script Web App URL ก่อนดำเนินการ");
            return;
        }

        const btn = document.getElementById("btn-sync-to-google");
        if (btn) btn.disabled = true;

        if (window.showToast) window.showToast("กำลังส่งข้อมูลขึ้น Google Drive & Sheets...", "info", 3000);

        try {
            const res = await window.posGoogleSync.syncAllData(store);
            if (window.showToast) window.showToast("ส่งข้อมูลขึ้น Google Drive & Sheets เรียบร้อยแล้ว ✅", "success");
            else alert("ส่งข้อมูลขึ้น Google Drive & Sheets เรียบร้อยแล้ว");
        } catch (err) {
            alert("เกิดข้อผิดพลาด: " + err.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    });

    // Restore All Data from Google Sheets Button
    document.getElementById("btn-load-from-google")?.addEventListener("click", async () => {
        if (!window.posGoogleSync || !window.posGoogleSync.isConfigured()) {
            alert("กรุณาระบุ Google Apps Script Web App URL ก่อนดำเนินการ");
            return;
        }

        if (!confirm("คุณต้องการดึงข้อมูลทั้งหมดจาก Google Sheets มาทับข้อมูลปัจจุบันในเครื่องหรือไม่?")) {
            return;
        }

        const btn = document.getElementById("btn-load-from-google");
        if (btn) btn.disabled = true;

        if (window.showToast) window.showToast("กำลังดึงข้อมูลจาก Google Sheets...", "info", 3000);

        try {
            const res = await window.posGoogleSync.loadAllData();
            if (res && res.data && store.restoreData(res.data)) {
                renderAllViews();
                if (window.showToast) window.showToast("ดึงข้อมูลจาก Google Sheets เรียบร้อยแล้ว ✅", "success");
                else alert("ดึงข้อมูลจาก Google Sheets เรียบร้อยแล้ว");
            } else {
                alert("ไม่สามารถอ่านข้อมูลจาก Google Sheets ได้ หรือข้อมูลไม่ถูกต้อง");
            }
        } catch (err) {
            alert("เกิดข้อผิดพลาด: " + err.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    });

    // CSV Export Link from Settings
    document.getElementById("btn-settings-export-csv")?.addEventListener("click", () => {
        document.getElementById("btn-export-sales")?.click();
    });

    // UNIFIED SAVE ALL SETTINGS BUTTON (Top Right)
    document.getElementById("btn-save-all-settings")?.addEventListener("click", () => {
        // System & Cash Float Settings
        const cashFloatInitial = parseFloat(document.getElementById("set-cash-float-initial")?.value) || 0;
        store.shopInfo.cashFloatInitial = cashFloatInitial;

        // Document Form URL Setting
        const docFormUrlVal = (document.getElementById("set-doc-form-url")?.value || "").trim();
        store.shopInfo.docFormUrl = docFormUrlVal;
        localStorage.setItem("pos_doc_form_url", docFormUrlVal);
        updateDocFormTestBtn();

        // Inventory Settings
        const lowStockLimit = parseInt(document.getElementById("set-low-stock-limit")?.value) || 5;
        store.shopInfo.lowStockLimit = lowStockLimit;
        const autoDeductStock = document.getElementById("set-auto-deduct-stock")?.checked;
        store.shopInfo.autoDeductStock = autoDeductStock !== false;

        // Sales History Settings
        const showDailySummary = document.getElementById("set-show-daily-summary")?.checked;
        store.shopInfo.showDailySummary = showDailySummary !== false;

        // Shop Profile & Receipt
        store.shopInfo.name = document.getElementById("set-shop-name")?.value || "";
        store.shopInfo.branch = document.getElementById("set-shop-branch")?.value || "";
        store.shopInfo.phone = document.getElementById("set-shop-phone")?.value || "";
        store.shopInfo.taxId = document.getElementById("set-shop-taxid")?.value || "";
        store.shopInfo.receiptFooter = document.getElementById("set-shop-receipt-footer")?.value || "";
        store.shopInfo.receiptPaperSize = document.getElementById("set-receipt-paper-size")?.value || "80mm";
        store.shopInfo.androidPrintMode = document.getElementById("set-android-print-mode")?.value || "standard";

        store.shopInfo.receiptHeaderLogoWidth = parseInt(document.getElementById("set-receipt-logo-top-width")?.value, 10) || 50;
        store.shopInfo.receiptFooterImageWidth = parseInt(document.getElementById("set-receipt-img-bottom-width")?.value, 10) || 50;

        // Dual Printers
        if (!store.shopInfo.printerReceipt) store.shopInfo.printerReceipt = {};
        store.shopInfo.printerReceipt.type = document.getElementById("printer-receipt-type")?.value || "system";
        store.shopInfo.printerReceipt.portName = document.getElementById("printer-receipt-port-name")?.value || "";

        if (!store.shopInfo.printerOrder) store.shopInfo.printerOrder = {};
        store.shopInfo.printerOrder.type = document.getElementById("printer-order-type")?.value || "system";
        store.shopInfo.printerOrder.portName = document.getElementById("printer-order-port-name")?.value || "";
        store.shopInfo.printerOrder.mode = document.getElementById("set-order-print-mode")?.value || "combined";

        // Sticker Printer
        if (!store.shopInfo.printerSticker) store.shopInfo.printerSticker = {};
        store.shopInfo.printerSticker.portName = document.getElementById("printer-sticker-port-name")?.value || "";
        store.shopInfo.printerSticker.orientation = document.getElementById("stk-orientation")?.value || "landscape";
        store.shopInfo.printerSticker.layout = {
            showShopName: document.getElementById("stk-opt-shop-name")?.checked !== false,
            showOrderNo: document.getElementById("stk-opt-queue")?.checked !== false,
            showItemName: document.getElementById("stk-opt-item-name")?.checked !== false,
            showOptions: document.getElementById("stk-opt-options")?.checked !== false,
            showPrice: document.getElementById("stk-opt-price")?.checked !== false,
            showDateTime: document.getElementById("stk-opt-datetime")?.checked !== false,
            fontSize: document.getElementById("stk-font-size")?.value || "medium"
        };

        // Payment & PromptPay
        store.shopInfo.promptPay = document.getElementById("set-promptpay-id")?.value || "";
        const setPpNameInput = document.getElementById("set-promptpay-name");
        if (setPpNameInput) store.shopInfo.promptPayName = setPpNameInput.value.trim();
        
        // VAT Settings
        const vatEnabledCb = document.getElementById("set-vat-enabled");
        const vatRateInput = document.getElementById("set-vat-rate");
        if (vatEnabledCb) {
            store.shopInfo.vatEnabled = vatEnabledCb.checked;
        }
        if (vatRateInput) {
            store.shopInfo.vatRate = parseFloat(vatRateInput.value) || 0;
        }

        store.save();
        if (window.showToast) {
            window.showToast("ทำการบันทึกเสร็จสิ้น", "success", 2500);
        } else if (typeof showToast === "function") {
            showToast("ทำการบันทึกเสร็จสิ้น", "success", 2500);
        }
    });

    // ----------------------------------------------------------------------
    // 8.5. PRODUCT OPTIONS MANAGEMENT & MODALS CONTROLLER
    // ----------------------------------------------------------------------
    const modalOptionGroup = document.getElementById("modal-option-group");
    const formOptionGroup = document.getElementById("form-option-group");
    const modalSelectProductOptions = document.getElementById("modal-select-product-options");

    let currentDraftChoices = [];
    let currentApplicableCategories = [];
    let currentApplicableProducts = [];

    // Render Product Options Table in Settings
    function renderProductOptionsView() {
        const tbody = document.getElementById("table-product-options-body");
        if (!tbody) return;

        tbody.innerHTML = "";

        const options = store.productOptions || [];
        if (options.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4 text-muted">ยังไม่มีกลุ่มตัวเลือกสินค้า กดปุ่ม "+ เพิ่มกลุ่มตัวเลือกใหม่" เพื่อสร้างตัวเลือก</td></tr>`;
            return;
        }

        options.forEach(grp => {
            const tr = document.createElement("tr");

            // Format choices summary
            const choicesSummary = (grp.choices || []).map(c => {
                const extra = c.priceExtra ? ` (${c.priceExtra > 0 ? '+' : ''}${c.priceExtra}฿)` : '';
                return `<code>${c.name}${extra}</code>`;
            }).join(" ");

            // Format application summary
            const catCount = (grp.applicableCategories || []).length;
            const prodCount = (grp.applicableProducts || []).length;
            let targetBadges = [];
            if (catCount > 0) targetBadges.push(`<span class="badge badge-primary">${catCount} หมวดหมู่</span>`);
            if (prodCount > 0) targetBadges.push(`<span class="badge badge-success">${prodCount} เมนูรายตัว</span>`);
            if (targetBadges.length === 0) targetBadges.push(`<span class="badge badge-secondary">ไม่ได้เลือก (ยังไม่เปิดใช้)</span>`);

            tr.innerHTML = `
                <td><strong>${grp.name}</strong></td>
                <td><span class="badge ${grp.allowMultiple ? 'badge-warning' : 'badge-info'}">${grp.allowMultiple ? 'เลือกได้หลายอย่าง' : 'เลือกได้ 1 อย่าง'}</span></td>
                <td><div style="display: flex; flex-wrap: wrap; gap: 0.25rem;">${choicesSummary || '-'}</div></td>
                <td><div style="display: flex; gap: 0.35rem; align-items: center;">${targetBadges.join(" ")}</div></td>
                <td class="text-right">
                    <button type="button" class="btn btn-secondary btn-sm btn-edit-opt-grp" data-id="${grp.id}" title="แก้ไขกลุ่มตัวเลือก"><i data-lucide="edit"></i></button>
                    <button type="button" class="btn btn-danger btn-sm btn-del-opt-grp" data-id="${grp.id}" title="ลบกลุ่มตัวเลือก"><i data-lucide="trash-2"></i></button>
                </td>
            `;

            tr.querySelector(".btn-edit-opt-grp").addEventListener("click", () => openOptionGroupModal(grp));
            tr.querySelector(".btn-del-opt-grp").addEventListener("click", () => {
                if (confirm(`คุณต้องการลบกลุ่มตัวเลือก "${grp.name}" ใช่หรือไม่?`)) {
                    store.deleteProductOptionGroup(grp.id);
                    renderProductOptionsView();
                }
            });

            tbody.appendChild(tr);
        });

        refreshIcons();
    }

    document.getElementById("btn-add-option-group")?.addEventListener("click", () => {
        openOptionGroupModal(null);
    });

    function openOptionGroupModal(group) {
        if (!formOptionGroup) return;
        formOptionGroup.reset();

        const titleEl = document.getElementById("modal-option-group-title");
        const idInput = document.getElementById("opt-grp-id");
        const nameInput = document.getElementById("opt-grp-name");
        const allowMultipleSelect = document.getElementById("opt-grp-allow-multiple");

        if (group) {
            if (titleEl) titleEl.innerHTML = `<i data-lucide="edit-3"></i> แก้ไขกลุ่มตัวเลือก: ${group.name}`;
            if (idInput) idInput.value = group.id;
            if (nameInput) nameInput.value = group.name;
            if (allowMultipleSelect) allowMultipleSelect.value = group.allowMultiple ? "true" : "false";

            currentDraftChoices = group.choices ? JSON.parse(JSON.stringify(group.choices)) : [];
            currentApplicableCategories = group.applicableCategories ? [...group.applicableCategories] : [];
            currentApplicableProducts = group.applicableProducts ? [...group.applicableProducts] : [];
        } else {
            if (titleEl) titleEl.innerHTML = `<i data-lucide="plus"></i> เพิ่มกลุ่มตัวเลือกใหม่`;
            if (idInput) idInput.value = "";
            if (allowMultipleSelect) allowMultipleSelect.value = "false";

            currentDraftChoices = [
                { id: "c_" + Date.now() + "_1", name: "", priceExtra: 0 },
                { id: "c_" + Date.now() + "_2", name: "", priceExtra: 0 }
            ];
            currentApplicableCategories = [];
            currentApplicableProducts = [];
        }

        renderChoiceRows();
        renderCategoryToggles();
        renderProductToggles();

        if (modalOptionGroup) modalOptionGroup.classList.remove("hidden");
    }

    // Dynamic Choice Rows Render
    function renderChoiceRows() {
        const container = document.getElementById("option-choices-container");
        if (!container) return;
        container.innerHTML = "";

        currentDraftChoices.forEach((choice, index) => {
            const row = document.createElement("div");
            row.className = "choice-row";
            row.innerHTML = `
                <span style="font-weight: 600; color: var(--text-muted); font-size: 0.85rem; width: 20px;">${index + 1}.</span>
                <input type="text" class="form-control choice-name-input" value="${choice.name || ''}" style="flex: 2;">
                <div style="display: flex; align-items: center; gap: 0.35rem; flex: 1;">
                    <span class="text-xs text-muted" style="white-space: nowrap;">ราคา (+/- ฿):</span>
                    <input type="number" class="form-control choice-price-input" step="any" value="${choice.priceExtra !== undefined ? choice.priceExtra : 0}" style="max-width: 100px;">
                </div>
                <button type="button" class="icon-btn-sm text-danger btn-del-choice-row" title="ลบตัวเลือกนี้"><i data-lucide="trash-2"></i></button>
            `;

            row.querySelector(".choice-name-input").addEventListener("input", (e) => {
                choice.name = e.target.value;
            });

            row.querySelector(".choice-price-input").addEventListener("input", (e) => {
                choice.priceExtra = parseFloat(e.target.value) || 0;
            });

            row.querySelector(".btn-del-choice-row").addEventListener("click", () => {
                currentDraftChoices.splice(index, 1);
                renderChoiceRows();
            });

            container.appendChild(row);
        });

        refreshIcons();
    }

    document.getElementById("btn-add-choice-row")?.addEventListener("click", () => {
        currentDraftChoices.push({
            id: "c_" + Date.now() + "_" + Math.random().toString(36).substring(2, 5),
            name: "",
            priceExtra: 0
        });
        renderChoiceRows();
    });

    // Category Toggle Chips
    function renderCategoryToggles() {
        const container = document.getElementById("opt-cat-toggles-container");
        if (!container) return;
        container.innerHTML = "";

        const cats = (store.categories || []).filter(c => c.id !== "cat_all");
        cats.forEach(cat => {
            const isSelected = currentApplicableCategories.includes(cat.id);
            const chip = document.createElement("button");
            chip.type = "button";
            chip.className = `toggle-chip ${isSelected ? 'active' : ''}`;
            chip.innerHTML = `<span>${cat.icon || '📦'} ${cat.name}</span> ${isSelected ? '✓' : ''}`;

            chip.addEventListener("click", () => {
                if (currentApplicableCategories.includes(cat.id)) {
                    currentApplicableCategories = currentApplicableCategories.filter(id => id !== cat.id);
                } else {
                    currentApplicableCategories.push(cat.id);
                }
                renderCategoryToggles();
            });

            container.appendChild(chip);
        });
    }

    // Product Toggle Cards
    function renderProductToggles() {
        const container = document.getElementById("opt-prod-toggles-container");
        if (!container) return;
        container.innerHTML = "";

        const prods = store.products || [];
        prods.forEach(prod => {
            const isSelected = currentApplicableProducts.includes(prod.id);
            const chip = document.createElement("button");
            chip.type = "button";
            chip.className = `toggle-chip ${isSelected ? 'active' : ''}`;
            chip.style.justifyContent = "space-between";
            chip.innerHTML = `
                <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${prod.icon || '📦'} ${prod.name}</span>
                <span>${isSelected ? '✓' : '+'}</span>
            `;

            chip.addEventListener("click", () => {
                if (currentApplicableProducts.includes(prod.id)) {
                    currentApplicableProducts = currentApplicableProducts.filter(id => id !== prod.id);
                } else {
                    currentApplicableProducts.push(prod.id);
                }
                renderProductToggles();
            });

            container.appendChild(chip);
        });
    }

    // Submit Option Group Form
    if (formOptionGroup) {
        formOptionGroup.addEventListener("submit", (e) => {
            e.preventDefault();

            const grpId = document.getElementById("opt-grp-id")?.value;
            const grpName = document.getElementById("opt-grp-name")?.value.trim();
            const allowMultiple = document.getElementById("opt-grp-allow-multiple")?.value === "true";

            if (!grpName) return;

            // Filter choices with non-empty names
            const validChoices = currentDraftChoices.filter(c => c.name && c.name.trim() !== "").map(c => ({
                id: c.id || ("c_" + Date.now() + "_" + Math.random().toString(36).substring(2, 5)),
                name: c.name.trim(),
                priceExtra: parseFloat(c.priceExtra) || 0
            }));

            if (validChoices.length === 0) {
                alert("กรุณาระบุชื่อตัวเลือกย่อยอย่างน้อย 1 รายการ");
                return;
            }

            const groupData = {
                id: grpId || undefined,
                name: grpName,
                allowMultiple: allowMultiple,
                choices: validChoices,
                applicableCategories: currentApplicableCategories,
                applicableProducts: currentApplicableProducts
            };

            store.saveProductOptionGroup(groupData);
            if (modalOptionGroup) modalOptionGroup.classList.add("hidden");
            renderProductOptionsView();
            if (window.showToast) window.showToast(`บันทึกกลุ่มตัวเลือก "${grpName}" เรียบร้อยแล้ว`, "success");
        });
    }

    // ----------------------------------------------------------------------
    // CASHIER OPTION SELECTION MODAL CONTROLLER
    // ----------------------------------------------------------------------
    let selectedModalProduct = null;
    let editingCartItemId = null;
    let selectedOptionMap = {}; // { groupGroupId: [ choiceObj, choiceObj ] }
    let optionModalQty = 1;

    function openSelectProductOptionsModal(product, editingCartItem = null) {
        if (!product) return;

        selectedModalProduct = product;
        editingCartItemId = editingCartItem ? (editingCartItem.cartItemId || editingCartItem.product.id) : null;
        selectedOptionMap = {};
        optionModalQty = editingCartItem ? editingCartItem.qty : 1;

        const groups = store.getOptionGroupsForProduct(product);
        if ((!groups || groups.length === 0) && !editingCartItem) {
            store.addToCart(product.id);
            return;
        }

        // Set default or existing selections
        if (editingCartItem && editingCartItem.selectedOptions) {
            (groups || []).forEach(grp => {
                selectedOptionMap[grp.id] = [];
                (grp.choices || []).forEach(choice => {
                    const match = editingCartItem.selectedOptions.find(opt => 
                        opt.choiceName === choice.name || (opt.groupName === grp.name && opt.choiceName === choice.name)
                    );
                    if (match) {
                        selectedOptionMap[grp.id].push({ ...choice, groupName: grp.name });
                    }
                });
            });
        } else {
            (groups || []).forEach(grp => {
                if (!grp.allowMultiple && grp.choices && grp.choices.length > 0) {
                    // Default to first choice for single-choice group
                    selectedOptionMap[grp.id] = [ { ...grp.choices[0], groupName: grp.name } ];
                } else {
                    selectedOptionMap[grp.id] = [];
                }
            });
        }

        // Set header info, product thumbnail & button text
        const nameEl = document.getElementById("opt-modal-prod-name");
        const priceEl = document.getElementById("opt-modal-prod-base-price");
        const thumbEl = document.getElementById("opt-modal-prod-thumb");
        const dialogEl = document.getElementById("opt-modal-dialog");
        const confirmBtn = document.getElementById("btn-confirm-add-options-to-cart");

        if (thumbEl) {
            if (product.image) {
                thumbEl.src = product.image;
                thumbEl.classList.remove("hidden");
            } else {
                thumbEl.src = "";
                thumbEl.classList.add("hidden");
            }
        }

        if (nameEl) {
            const modePrefix = editingCartItem ? "แก้ไขตัวเลือกรายการ:" : "เลือกตัวเลือกสินค้า:";
            nameEl.innerHTML = `<span>${modePrefix} ${product.name}</span>`;
        }
        if (priceEl) priceEl.textContent = `ราคาเริ่มต้น: ฿${Number(product.price || 0).toLocaleString(undefined, {minimumFractionDigits: 2})}`;

        // Auto-fit modal width & columns based on number of option groups so content fits without scrolling
        if (dialogEl) {
            dialogEl.classList.remove("cols-1", "cols-2", "cols-3");
            const gCount = (groups || []).length;
            if (gCount <= 1) {
                dialogEl.classList.add("cols-1");
            } else if (gCount >= 5) {
                dialogEl.classList.add("cols-3");
            } else {
                dialogEl.classList.add("cols-2");
            }
        }

        if (confirmBtn) {
            confirmBtn.innerHTML = editingCartItem ? 
                `<i data-lucide="check"></i> บันทึกการแก้ไขรายการ` : 
                `<i data-lucide="shopping-cart"></i> เพิ่มลงในบิล`;
        }

        renderOptionModalGroupsUI(groups || []);
        updateOptionModalCalculatedPrice();

        if (modalSelectProductOptions) modalSelectProductOptions.classList.remove("hidden");
        refreshIcons();
    }
    window.openSelectProductOptionsModal = openSelectProductOptionsModal;

    function renderOptionModalGroupsUI(groups) {
        const container = document.getElementById("opt-modal-groups-container");
        if (!container) return;
        container.innerHTML = "";

        if (groups.length === 0) {
            container.innerHTML = `<div class="text-muted text-center py-3">สินค้านี้ไม่มีตัวเลือกเพิ่มเติม</div>`;
            return;
        }

        groups.forEach(grp => {
            const grpCard = document.createElement("div");
            grpCard.className = "option-group-card";

            const selectedChoices = selectedOptionMap[grp.id] || [];

            grpCard.innerHTML = `
                <div class="option-group-title">
                    <span>${grp.name}</span>
                    <small class="text-muted" style="font-weight: 400; font-size: 0.78rem;">${grp.allowMultiple ? '(เลือกได้หลายอย่าง)' : '(เลือกได้ 1 อย่าง)'}</small>
                </div>
                <div class="option-pills-grid" id="pills-grid-${grp.id}">
                    <!-- Dynamic Pills -->
                </div>
            `;

            const pillsGrid = grpCard.querySelector(`#pills-grid-${grp.id}`);

            (grp.choices || []).forEach(choice => {
                const isSelected = selectedChoices.some(c => c.id === choice.id || c.name === choice.name);
                const pill = document.createElement("button");
                pill.type = "button";
                pill.className = `option-pill-btn ${isSelected ? 'active' : ''}`;

                const extraText = choice.priceExtra ? ` (${choice.priceExtra > 0 ? '+' : ''}${choice.priceExtra}฿)` : '';
                pill.textContent = `${choice.name}${extraText}`;

                pill.addEventListener("click", () => {
                    if (grp.allowMultiple) {
                        // Toggle choice in multi-select
                        if (selectedChoices.some(c => c.id === choice.id || c.name === choice.name)) {
                            selectedOptionMap[grp.id] = selectedChoices.filter(c => c.id !== choice.id && c.name !== choice.name);
                        } else {
                            selectedOptionMap[grp.id].push({ ...choice, groupName: grp.name });
                        }
                    } else {
                        // Single-select
                        selectedOptionMap[grp.id] = [ { ...choice, groupName: grp.name } ];
                    }

                    renderOptionModalGroupsUI(groups);
                    updateOptionModalCalculatedPrice();
                });

                pillsGrid.appendChild(pill);
            });

            container.appendChild(grpCard);
        });
    }

    function updateOptionModalCalculatedPrice() {
        if (!selectedModalProduct) return;

        let totalExtra = 0;
        Object.keys(selectedOptionMap).forEach(grpId => {
            const choices = selectedOptionMap[grpId] || [];
            choices.forEach(c => {
                totalExtra += (c.priceExtra || 0);
            });
        });

        const unitPrice = selectedModalProduct.price + totalExtra;
        const total = unitPrice * optionModalQty;

        const qtyEl = document.getElementById("opt-qty-display");
        const priceEl = document.getElementById("opt-modal-calculated-price");

        if (qtyEl) qtyEl.textContent = optionModalQty;
        if (priceEl) priceEl.textContent = `฿${total.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
    }

    // Modal Qty Buttons
    document.getElementById("btn-opt-qty-minus")?.addEventListener("click", () => {
        if (optionModalQty > 1) {
            optionModalQty--;
            updateOptionModalCalculatedPrice();
        }
    });

    document.getElementById("btn-opt-qty-plus")?.addEventListener("click", () => {
        optionModalQty++;
        updateOptionModalCalculatedPrice();
    });

    // Confirm Add or Edit Options in Cart
    document.getElementById("btn-confirm-add-options-to-cart")?.addEventListener("click", () => {
        if (!selectedModalProduct) return;

        const flatOptions = [];
        Object.keys(selectedOptionMap).forEach(grpId => {
            const choices = selectedOptionMap[grpId] || [];
            choices.forEach(c => {
                flatOptions.push({
                    groupName: c.groupName || "",
                    choiceName: c.name,
                    priceExtra: parseFloat(c.priceExtra) || 0
                });
            });
        });

        if (editingCartItemId) {
            store.updateCartItemOptionsAndQty(editingCartItemId, flatOptions, optionModalQty);
            if (window.showToast) window.showToast(`อัปเดตตัวเลือก "${selectedModalProduct.name}" เรียบร้อย`, "success", 1500);
        } else {
            store.addToCart(selectedModalProduct.id, flatOptions, optionModalQty);
        }

        if (modalSelectProductOptions) modalSelectProductOptions.classList.add("hidden");
    });

    // ----------------------------------------------------------------------
    // 9. DAILY SETTLEMENT (ปิดยอดรายวัน) CONTROLLER & Numpad Touch System
    // ----------------------------------------------------------------------
    let settlementExpenses = [];
    let numpadTargetInput = null;
    let hasPromptedTransferRefund = false;

    function renderSettlementView() {
        const dateBadge = document.getElementById("settlement-date-badge");
        const refBadge = document.getElementById("settlement-ref-badge");
        const userBadge = document.getElementById("settlement-user-badge");
        const now = new Date();

        const yy = String(now.getFullYear()).slice(-2);
        const mm = String(now.getMonth() + 1).padStart(2, '0');
        const dd = String(now.getDate()).padStart(2, '0');
        const docNumber = `POS${yy}${mm}${dd}`;

        if (refBadge) {
            refBadge.innerHTML = `<i data-lucide="hash"></i> เลขที่: ${docNumber}`;
        }
        if (userBadge) {
            const curUser = store.getCurrentUser ? store.getCurrentUser() : null;
            userBadge.innerHTML = `<i data-lucide="user"></i> ผู้บันทึก: ${curUser ? curUser.email : 'nimbuscoff@gmail.com'}`;
        }
        if (dateBadge) {
            const dateStr = now.toLocaleDateString("th-TH", {
                weekday: "short", day: "numeric", month: "short", year: "numeric"
            });
            dateBadge.innerHTML = `<i data-lucide="calendar"></i> วันที่: ${dateStr}`;
        }

        // Populate Bank Account Selectors
        const incomeSelect = document.getElementById("settle-select-income-bank");
        const destSelect = document.getElementById("settle-select-destination-bank");
        const shopAccounts = store.getShopBankAccounts ? store.getShopBankAccounts() : [];

        if (incomeSelect) {
            const prevVal = incomeSelect.value;
            incomeSelect.innerHTML = "";
            shopAccounts.forEach(acc => {
                const opt = document.createElement("option");
                opt.value = acc.id;
                opt.textContent = `${acc.accountName} (${acc.bankName} - ${acc.accountNumber})`;
                if (prevVal === acc.id || (!prevVal && (acc.isDefaultIncome || acc.accountName.includes("Nimbus")))) {
                    opt.selected = true;
                }
                incomeSelect.appendChild(opt);
            });
        }

        if (destSelect) {
            const prevVal = destSelect.value;
            destSelect.innerHTML = "";
            shopAccounts.forEach(acc => {
                const opt = document.createElement("option");
                opt.value = acc.id;
                opt.textContent = `${acc.accountName} (${acc.bankName} - ${acc.accountNumber})`;
                if (prevVal === acc.id || (!prevVal && (acc.isDefaultDestination || acc.accountName.includes("MAKE")))) {
                    opt.selected = true;
                }
                destSelect.appendChild(opt);
            });
        }

        // 1. Calculate Today's POS Summary
        const todayStart = getStartOfDay(now).getTime();
        const todayEnd = getEndOfDay(now).getTime();

        const todayOrders = store.orders.filter(o => {
            const t = new Date(o.timestamp).getTime();
            return t >= todayStart && t <= todayEnd;
        });

        const completedOrders = todayOrders.filter(o => o.status !== "cancelled");

        const posTotalRevenue = completedOrders.reduce((sum, o) => sum + (o.totals?.grandTotal || 0), 0);
        const cashOrders = completedOrders.filter(o => o.payment?.method === "cash");
        const posCashRevenue = cashOrders.reduce((sum, o) => sum + (o.totals?.grandTotal || 0), 0);
        
        const promptPayOrders = completedOrders.filter(o => o.payment?.method === "promptpay");
        const posPromptPayRevenue = promptPayOrders.reduce((sum, o) => sum + (o.totals?.grandTotal || 0), 0);

        const onlineOrders = completedOrders.filter(o => o.payment?.method !== "cash" && o.payment?.method !== "promptpay");
        const posOnlineRevenue = onlineOrders.reduce((sum, o) => sum + (o.totals?.grandTotal || 0), 0);

        const posDiscountTotal = completedOrders.reduce((sum, o) => sum + (o.totals?.discountAmount || 0), 0);

        // Update Section 1 UI
        const posTotEl = document.getElementById("settle-pos-total-revenue");
        if (posTotEl) posTotEl.textContent = `฿${posTotalRevenue.toLocaleString(undefined, {minimumFractionDigits: 2})}`;

        const posCashEl = document.getElementById("settle-pos-cash-revenue");
        if (posCashEl) posCashEl.textContent = `฿${posCashRevenue.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
        const posCashCntEl = document.getElementById("settle-pos-cash-count");
        if (posCashCntEl) posCashCntEl.textContent = `${cashOrders.length} บิล`;

        const posPpEl = document.getElementById("settle-pos-promptpay-revenue");
        if (posPpEl) posPpEl.textContent = `฿${posPromptPayRevenue.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
        const posPpCntEl = document.getElementById("settle-pos-promptpay-count");
        if (posPpCntEl) posPpCntEl.textContent = `${promptPayOrders.length} บิล`;

        const posOnEl = document.getElementById("settle-pos-online-revenue");
        if (posOnEl) posOnEl.textContent = `฿${posOnlineRevenue.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
        const posOnCntEl = document.getElementById("settle-pos-online-count");
        if (posOnCntEl) posOnCntEl.textContent = `${onlineOrders.length} บิล`;

        const posDiscEl = document.getElementById("settle-pos-discount-total");
        if (posDiscEl) posDiscEl.textContent = `฿${posDiscountTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}`;

        renderExpenseRows();
        updateSettlementCalculations();
        refreshIcons();
    }

    function renderExpenseRows() {
        const container = document.getElementById("expense-items-container");
        if (!container) return;
        container.innerHTML = "";

        const categoryOptions = [
            "ซื้อของสด/วัตถุดิบ",
            "ค่าอุปกรณ์/เครื่องใช้",
            "ค่าน้ำแข็ง/เครื่องดื่ม",
            "ค่าเดินทาง/ค่าขนส่ง",
            "คืนเงินลูกค้า",
            "อื่นๆ (ระบุเอง)"
        ];

        settlementExpenses.forEach((item, index) => {
            const row = document.createElement("div");
            row.className = "expense-row-item";
            
            const isCustomCat = !categoryOptions.includes(item.category) && item.category !== "";
            const selectedCat = isCustomCat ? "อื่นๆ (ระบุเอง)" : item.category;

            row.innerHTML = `
                <select class="form-select expense-cat-select" data-index="${index}" style="flex: 1;">
                    ${categoryOptions.map(c => `<option value="${c}" ${c === selectedCat ? 'selected' : ''}>${c}</option>`).join("")}
                </select>
                <input type="text" class="form-control expense-custom-input ${selectedCat === 'อื่นๆ (ระบุเอง)' ? '' : 'hidden'}" data-index="${index}" value="${isCustomCat ? item.category : ''}" style="flex: 1;">
                <input type="number" class="form-control expense-amount-input settle-calc-input" data-index="${index}" value="${item.amount || ''}" step="any" style="width: 130px; font-weight: 700;">
                <button type="button" class="btn btn-danger btn-sm btn-del-expense" data-index="${index}" title="ลบรายการ"><i data-lucide="trash-2"></i></button>
            `;

            const selectEl = row.querySelector(".expense-cat-select");
            const customEl = row.querySelector(".expense-custom-input");
            const amountEl = row.querySelector(".expense-amount-input");
            const delBtn = row.querySelector(".btn-del-expense");

            selectEl.addEventListener("change", (e) => {
                const val = e.target.value;
                if (val === "อื่นๆ (ระบุเอง)") {
                    customEl.classList.remove("hidden");
                    item.category = customEl.value || "อื่นๆ";
                } else {
                    customEl.classList.add("hidden");
                    item.category = val;
                }
                updateSettlementCalculations();
            });

            customEl.addEventListener("input", (e) => {
                item.category = e.target.value;
                updateSettlementCalculations();
            });

            amountEl.addEventListener("input", (e) => {
                item.amount = parseFloat(e.target.value) || 0;
                updateSettlementCalculations();
            });

            delBtn.addEventListener("click", () => {
                settlementExpenses.splice(index, 1);
                renderExpenseRows();
                updateSettlementCalculations();
            });

            container.appendChild(row);
        });

        if (window.lucide) lucide.createIcons();
    }

    document.getElementById("btn-add-expense-row")?.addEventListener("click", () => {
        settlementExpenses.push({
            category: "ซื้อของสด/วัตถุดิบ",
            amount: 0
        });
        renderExpenseRows();
        updateSettlementCalculations();
    });

    function updateSettlementCalculations() {
        const denoms = [1000, 500, 100, 50, 20, 10, 5, 2, 1];
        let totalCashInDrawer = 0;

        denoms.forEach(d => {
            const qtyInput = document.getElementById(`denom-qty-${d}`);
            const sumEl = document.getElementById(`denom-sum-${d}`);
            const qty = parseInt(qtyInput?.value) || 0;
            const subtotal = qty * d;
            totalCashInDrawer += subtotal;
            if (sumEl) sumEl.textContent = `฿${subtotal.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
        });

        const drawerTotalEl = document.getElementById("cash-in-drawer-total");
        if (drawerTotalEl) drawerTotalEl.textContent = `฿${totalCashInDrawer.toLocaleString(undefined, {minimumFractionDigits: 2})}`;

        const hiddenFloatEl = document.getElementById("cash-float-initial");
        const activeShiftInfo = JSON.parse(localStorage.getItem("NIMBUS_ACTIVE_SHIFT") || "null");
        const floatFromDom = hiddenFloatEl && hiddenFloatEl.value !== "" ? parseFloat(hiddenFloatEl.value) : NaN;
        const floatInitial = !isNaN(floatFromDom)
            ? floatFromDom
            : Number((activeShiftInfo && activeShiftInfo.startingFloat !== undefined ? activeShiftInfo.startingFloat : store.shopInfo.cashFloatInitial) || 0);
        const displayFloatEl = document.getElementById("settle-display-cash-float");
        if (displayFloatEl) displayFloatEl.textContent = `฿${floatInitial.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
        if (hiddenFloatEl && hiddenFloatEl.value === "") hiddenFloatEl.value = floatInitial;

        const actualPromptPay = parseFloat(document.getElementById("count-promptpay-actual")?.value) || 0;

        const onlineLineman = parseFloat(document.getElementById("online-sales-lineman")?.value) || 0;
        const onlineGov = parseFloat(document.getElementById("online-sales-gov")?.value) || 0;
        const totalOnlineSales = onlineLineman + onlineGov;

        const totalExpenses = settlementExpenses.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);
        const expensesBanner = document.getElementById("expenses-grand-total");
        if (expensesBanner) expensesBanner.textContent = `฿${totalExpenses.toLocaleString(undefined, {minimumFractionDigits: 2})}`;

        const formulaDrawer = document.getElementById("formula-cash-drawer");
        const formulaExp = document.getElementById("formula-expenses");
        const formulaCalcCash = document.getElementById("formula-calculated-cash");
        const netDepositEl = document.getElementById("net-cash-deposit-display");

        const calculatedCash = totalCashInDrawer + totalExpenses;
        const netDeposit = Math.max(0, totalCashInDrawer - floatInitial);

        if (formulaDrawer) formulaDrawer.textContent = `฿${totalCashInDrawer.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
        if (formulaExp) formulaExp.textContent = `฿${totalExpenses.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
        if (formulaCalcCash) formulaCalcCash.textContent = `฿${calculatedCash.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
        if (netDepositEl) netDepositEl.textContent = `฿${netDeposit.toLocaleString(undefined, {minimumFractionDigits: 2})}`;

        const now = new Date();
        const todayStart = getStartOfDay(now).getTime();
        const todayEnd = getEndOfDay(now).getTime();
        const todayOrders = store.orders.filter(o => {
            const t = new Date(o.timestamp).getTime();
            return t >= todayStart && t <= todayEnd && o.status !== "cancelled";
        });

        const posTotalRevenue = todayOrders.reduce((sum, o) => sum + (o.totals?.grandTotal || 0), 0);
        const posCashRevenue = todayOrders.filter(o => o.payment?.method === "cash").reduce((sum, o) => sum + (o.totals?.grandTotal || 0), 0);
        const posPromptPayRevenue = todayOrders.filter(o => o.payment?.method === "promptpay").reduce((sum, o) => sum + (o.totals?.grandTotal || 0), 0);
        const posOtherRevenue = Math.max(0, posTotalRevenue - posCashRevenue - posPromptPayRevenue);

        let transferOver = parseFloat(document.getElementById("input-transfer-over")?.value) || 0;
        let transferShort = parseFloat(document.getElementById("input-transfer-short")?.value) || 0;

        if (actualPromptPay > 0 && Math.abs(actualPromptPay - posPromptPayRevenue) > 0.01 && !hasPromptedTransferRefund) {
            hasPromptedTransferRefund = true;
            openRefundPromptModal(posPromptPayRevenue, actualPromptPay);
        }

        // Net cash from sales = Cash counted in drawer MINUS Starting Shift Float
        const netCashFromSales = totalCashInDrawer - floatInitial;
        const rule1Pass = Math.abs((posCashRevenue + posPromptPayRevenue + posOtherRevenue) - posTotalRevenue) <= 0.5;
        const rule2Pass = Math.abs((netCashFromSales + totalExpenses) - posCashRevenue) <= 0.5;
        const rule3Pass = Math.abs(posPromptPayRevenue - (actualPromptPay - transferOver + transferShort)) <= 0.5;

        updateRuleStatusBadge("rule-status-1", rule1Pass, `1. ยอดขายรวม POS: (เงินสด ฿${posCashRevenue.toLocaleString()} + โอน ฿${posPromptPayRevenue.toLocaleString()} + อื่นๆ/ออนไลน์ ฿${posOtherRevenue.toLocaleString()}) = ฿${posTotalRevenue.toLocaleString()} | ยอดออนไลน์เสริม ฿${totalOnlineSales.toLocaleString()}`);
        updateRuleStatusBadge("rule-status-2", rule2Pass, `2. ยอดเงินสดสุทธิ: (ในถาด ฿${totalCashInDrawer.toLocaleString()} - เงินทอนตั้งต้น ฿${floatInitial.toLocaleString()} + ค่าใช้จ่าย ฿${totalExpenses.toLocaleString()}) = ฿${(netCashFromSales + totalExpenses).toLocaleString()} ↔ POS ฿${posCashRevenue.toLocaleString()}`);
        updateRuleStatusBadge("rule-status-3", rule3Pass, `3. ยอดเงินโอน: ยอดโอน POS (฿${posPromptPayRevenue.toLocaleString()}) ↔ นับได้จริง ฿${actualPromptPay.toLocaleString()} (เกิน ฿${transferOver.toLocaleString()} / ขาด ฿${transferShort.toLocaleString()})`);

        const alertBanner = document.getElementById("settlement-discrepancy-alert");
        const errorList = document.getElementById("discrepancy-list-errors");
        const saveBtn = document.getElementById("btn-save-settlement");

        const errors = [];
        if (!rule1Pass) {
            errors.push(`ยอดขายรวมไม่ตรงกัน: POS รวม ฿${posTotalRevenue.toFixed(2)}`);
        }
        if (!rule2Pass) {
            const diff = (netCashFromSales + totalExpenses) - posCashRevenue;
            errors.push(`ยอดเงินสดต่างจาก POS: เงินสดสุทธิ (฿${netCashFromSales.toFixed(2)}) + ค่าใช้จ่าย (฿${totalExpenses.toFixed(2)}) ต่างจากยอดขายเงินสด POS (฿${posCashRevenue.toFixed(2)}) อยู่ ${diff > 0 ? 'เกิน' : 'ขาด'} ฿${Math.abs(diff).toFixed(2)}`);
        }
        if (!rule3Pass) {
            const diff = (actualPromptPay - transferOver + transferShort) - posPromptPayRevenue;
            errors.push(`ยอดเงินโอนต่างจาก POS: เงินโอนปรับปรุงแล้วต่างจากยอดโอน POS (฿${posPromptPayRevenue.toFixed(2)}) อยู่ ${diff > 0 ? 'เกิน' : 'ขาด'} ฿${Math.abs(diff).toFixed(2)}`);
        }

        if (errors.length > 0) {
            if (alertBanner) alertBanner.classList.remove("hidden");
            if (errorList) errorList.innerHTML = errors.map(e => `<li>⚠️ ${e}</li>`).join("");
        } else {
            if (alertBanner) alertBanner.classList.add("hidden");
            if (errorList) errorList.innerHTML = "";
        }
        // Always keep Save button clickable so cashier can close shift even with a known over/short variance (asks confirmation!)
        if (saveBtn) {
            saveBtn.disabled = false;
            saveBtn.dataset.hasDiscrepancy = errors.length > 0 ? "1" : "0";
            saveBtn.dataset.discrepancySummary = errors.join("\n");
        }
    }

    function updateRuleStatusBadge(elementId, isPass, labelText) {
        const el = document.getElementById(elementId);
        if (!el) return;

        el.className = `rule-status-item ${isPass ? 'pass' : 'fail'}`;
        el.innerHTML = `
            <i data-lucide="${isPass ? 'check-circle' : 'alert-triangle'}"></i>
            <span>${labelText}</span>
        `;
    }

    document.querySelectorAll(".denom-input, .settle-calc-input").forEach(input => {
        input.addEventListener("input", updateSettlementCalculations);
    });

    const numpadModal = document.getElementById("modal-numpad-calculator");
    const numpadDisplay = document.getElementById("numpad-display-val");

    function openNumpadForInput(input) {
        numpadTargetInput = input;
        let fieldTitle = "";
        
        const denomVal = input.getAttribute("data-denom");
        if (denomVal) {
            fieldTitle = `จำนวนธนบัตร/เหรียญ ${denomVal} บาท`;
        } else if (input.id === "online-sales-lineman") {
            fieldTitle = "ยอดขาย Line Man (บาท)";
        } else if (input.id === "online-sales-gov") {
            fieldTitle = "ยอดขาย โครงการรัฐ / Delivery (บาท)";
        } else if (input.id === "count-promptpay-actual") {
            fieldTitle = "ยอดเงินโอนนับจริง (บาท)";
        } else if (input.id === "cash-float-initial") {
            fieldTitle = "เงินทอนตั้งต้นกะ (บาท)";
        } else if (input.id === "input-refund-amount") {
            fieldTitle = "จำนวนเงินคืนลูกค้า (บาท)";
        } else if (input.classList.contains("expense-amount-input")) {
            const row = input.closest(".expense-row-item");
            const selectEl = row?.querySelector(".expense-cat-select");
            const catName = selectEl?.value === "อื่นๆ (ระบุเอง)" ? (row?.querySelector(".expense-custom-input")?.value || "อื่นๆ") : selectEl?.value;
            fieldTitle = `ค่าใช้จ่าย: ${catName || "ประจำวัน"}`;
        } else {
            const labelEl = input.previousElementSibling || input.parentElement?.querySelector("label");
            fieldTitle = labelEl ? labelEl.textContent.trim() : "กรอกจำนวน";
        }

        const titleEl = document.getElementById("numpad-field-title");
        if (titleEl) titleEl.textContent = fieldTitle;

        if (numpadDisplay) numpadDisplay.textContent = input.value || "0";
        if (numpadModal) numpadModal.classList.remove("hidden");
    }

    function applyAndCloseNumpad() {
        if (numpadTargetInput && numpadDisplay) {
            numpadTargetInput.value = numpadDisplay.textContent || "0";
            updateSettlementCalculations();
        }
        if (numpadModal) {
            numpadModal.classList.add("hidden");
        }
    }

    document.addEventListener("click", (e) => {
        const targetInput = e.target.closest(".denom-input, #count-promptpay-actual, #online-sales-lineman, #online-sales-gov, #cash-float-initial, .expense-amount-input, #input-refund-amount");
        if (targetInput) {
            if (numpadModal && !numpadModal.classList.contains("hidden") && numpadTargetInput && numpadTargetInput !== targetInput) {
                applyAndCloseNumpad();
            }
            openNumpadForInput(targetInput);
            return;
        }

        // Outside Click: If numpad modal is visible and click is outside .modal-dialog, AUTO SAVE & CLOSE
        if (numpadModal && !numpadModal.classList.contains("hidden")) {
            const dialog = numpadModal.querySelector(".modal-dialog");
            if (dialog && !dialog.contains(e.target)) {
                applyAndCloseNumpad();
            }
        }
    });

    // Global handler for numeric inputs: Auto-select on focus and strip leading zeros
    document.addEventListener("focusin", (e) => {
        if (e.target.matches("input[type='number']")) {
            e.target.select();
        }
    });

    document.addEventListener("input", (e) => {
        if (e.target.matches("input[type='number']")) {
            const cleanVal = e.target.value.replace(/^0+(?=\d)/, '');
            if (cleanVal !== e.target.value) {
                e.target.value = cleanVal;
            }
        }
    });

    if (numpadModal) {
        numpadModal.querySelectorAll(".btn-numpad").forEach(btn => {
            btn.addEventListener("click", () => {
                const key = btn.getAttribute("data-key");
                let curVal = numpadDisplay ? numpadDisplay.textContent : "0";

                if (key === "clear") {
                    curVal = "0";
                } else if (key === "backspace") {
                    curVal = curVal.length > 1 ? curVal.slice(0, -1) : "0";
                } else {
                    curVal = curVal === "0" ? key : curVal + key;
                }

                // Strip leading zero if typed
                curVal = curVal.replace(/^0+(?=\d)/, '');

                if (numpadDisplay) numpadDisplay.textContent = curVal;
            });
        });

        document.getElementById("btn-numpad-apply")?.addEventListener("click", () => {
            applyAndCloseNumpad();
        });
    }

    const refundModal = document.getElementById("modal-refund-check");
    function openRefundPromptModal(posTarget, actualCounted) {
        const diff = actualCounted - posTarget;
        const descEl = document.getElementById("refund-prompt-desc");
        if (descEl) {
            descEl.textContent = `ยอดโอน POS = ฿${posTarget.toLocaleString()}, ยอดโอนนับจริง = ฿${actualCounted.toLocaleString()} (ต่างกัน ${diff > 0 ? 'โอนเกิน' : 'โอนขาด'} ฿${Math.abs(diff).toLocaleString()})`;
        }
        document.getElementById("refund-amount-group")?.classList.add("hidden");
        if (refundModal) refundModal.classList.remove("hidden");
    }

    document.getElementById("btn-refund-yes")?.addEventListener("click", () => {
        const group = document.getElementById("refund-amount-group");
        if (group) group.classList.remove("hidden");
    });

    document.getElementById("btn-refund-no")?.addEventListener("click", () => {
        if (refundModal) refundModal.classList.add("hidden");
        const diffInputs = document.getElementById("transfer-diff-inputs-group");
        if (diffInputs) diffInputs.classList.remove("hidden");

        const actualPromptPay = parseFloat(document.getElementById("count-promptpay-actual")?.value) || 0;
        const now = new Date();
        const todayStart = getStartOfDay(now).getTime();
        const todayEnd = getEndOfDay(now).getTime();
        const posPromptPay = store.orders.filter(o => o.status !== "cancelled" && o.payment?.method === "promptpay" && new Date(o.timestamp).getTime() >= todayStart && new Date(o.timestamp).getTime() <= todayEnd).reduce((sum, o) => sum + (o.totals?.grandTotal || 0), 0);

        const diff = actualPromptPay - posPromptPay;
        if (diff > 0) {
            document.getElementById("input-transfer-over").value = diff;
            document.getElementById("input-transfer-short").value = 0;
        } else {
            document.getElementById("input-transfer-over").value = 0;
            document.getElementById("input-transfer-short").value = Math.abs(diff);
        }

        updateSettlementCalculations();
    });

    document.getElementById("btn-confirm-refund-entry")?.addEventListener("click", () => {
        const amt = parseFloat(document.getElementById("input-refund-amount")?.value) || 0;
        if (amt > 0) {
            settlementExpenses.push({
                category: "คืนเงินลูกค้า",
                amount: amt
            });
            renderExpenseRows();
            updateSettlementCalculations();
            if (refundModal) refundModal.classList.add("hidden");
            if (window.showToast) window.showToast(`เพิ่มรายการ "คืนเงินลูกค้า ฿${amt}" ในหมวดค่าใช้จ่ายเรียบร้อย`, "success");
        }
    });

    // Shift Status Badge Click -> Open New Shift (with Starting Float) or Jump to Daily Settlement
    function updateShiftBadgeUI() {
        const badge = document.getElementById("shift-status");
        if (!badge) return;
        const shiftInfo = JSON.parse(localStorage.getItem("NIMBUS_ACTIVE_SHIFT") || "null");
        if (shiftInfo && shiftInfo.isOpen === false) {
            badge.className = "badge badge-secondary";
            badge.innerHTML = `<i data-lucide="lock"></i> ปิดกะแล้ว (คลิกเปิดกะใหม่)`;
        } else {
            const floatVal = shiftInfo && shiftInfo.startingFloat !== undefined ? Number(shiftInfo.startingFloat) : 0;
            badge.className = "badge badge-success";
            badge.innerHTML = `<i data-lucide="circle-dot"></i> เปิดกะขาย${floatVal > 0 ? ` (ทอน ฿${floatVal.toLocaleString()})` : ''}`;
        }
        refreshIcons();
    }
    updateShiftBadgeUI();

    document.getElementById("shift-status")?.addEventListener("click", () => {
        const shiftInfo = JSON.parse(localStorage.getItem("NIMBUS_ACTIVE_SHIFT") || "null");
        if (shiftInfo && shiftInfo.isOpen === false) {
            const floatStr = prompt("เปิดกะขายใหม่ — กรุณาระบุยอดเงินทอนตั้งต้นในลิ้นชัก (บาท):", String(shiftInfo.startingFloat || 1000));
            if (floatStr === null) return;
            const startingFloat = Math.max(0, parseFloat(floatStr.replace(/,/g, "")) || 0);
            if (!store.shopInfo) store.shopInfo = {};
            store.shopInfo.cashFloatInitial = startingFloat;
            store.save();
            localStorage.setItem("NIMBUS_ACTIVE_SHIFT", JSON.stringify({
                isOpen: true,
                openedAt: new Date().toISOString(),
                startingFloat
            }));
            const floatInp = document.getElementById("cash-float-initial");
            if (floatInp) floatInp.value = startingFloat;
            updateShiftBadgeUI();
            if (window.showToast) window.showToast(`✅ เปิดกะขายใหม่เรียบร้อย (เงินทอนตั้งต้น ฿${startingFloat.toLocaleString()})`, "success", 2500);
        } else {
            const floatStr = prompt("ตั้งค่าเงินทอนตั้งต้นเปิดกะ (บาท) — หรือกดยกเลิกเพื่อไปหน้าปิดยอดรายวัน:", String((shiftInfo && shiftInfo.startingFloat) || document.getElementById("cash-float-initial")?.value || 0));
            if (floatStr !== null) {
                const startingFloat = Math.max(0, parseFloat(floatStr.replace(/,/g, "")) || 0);
                if (!store.shopInfo) store.shopInfo = {};
                store.shopInfo.cashFloatInitial = startingFloat;
                store.save();
                localStorage.setItem("NIMBUS_ACTIVE_SHIFT", JSON.stringify({
                    isOpen: true,
                    openedAt: (shiftInfo && shiftInfo.openedAt) || new Date().toISOString(),
                    startingFloat
                }));
                const floatInp = document.getElementById("cash-float-initial");
                if (floatInp) floatInp.value = startingFloat;
                updateShiftBadgeUI();
                updateSettlementCalculations();
                if (window.showToast) window.showToast(`อัปเดตเงินทอนตั้งต้นเปิดกะเป็น ฿${startingFloat.toLocaleString()} แล้ว`, "success", 2200);
            }
        }
    });

    document.getElementById("btn-save-settlement")?.addEventListener("click", async () => {
        const saveBtn = document.getElementById("btn-save-settlement");
        if (saveBtn && saveBtn.dataset.hasDiscrepancy === "1") {
            const okForce = confirm(`⚠️ พบยอดต่างจากระบบ POS:\n${saveBtn.dataset.discrepancySummary || ""}\n\nต้องการยืนยันปิดกะและบันทึกยอดนี้เข้า Google Sheets ใช่หรือไม่?`);
            if (!okForce) return;
        }
        const origBtnHtml = saveBtn ? saveBtn.innerHTML : "";
        if (saveBtn) {
            saveBtn.disabled = true;
            saveBtn.innerHTML = `<i data-lucide="loader-2" class="spin"></i> กำลังบันทึกปิดยอดและซิงค์เข้า Google Sheets...`;
            refreshIcons();
        }
        try {
        const now = new Date();
        const yy = String(now.getFullYear()).slice(-2);
        const mm = String(now.getMonth() + 1).padStart(2, '0');
        const dd = String(now.getDate()).padStart(2, '0');
        const docNumber = `POS${yy}${mm}${dd}`;

        const denoms = [1000, 500, 100, 50, 20, 10, 5, 2, 1];
        const denomCounts = {};
        let totalCashInDrawer = 0;

        denoms.forEach(d => {
            const qty = parseInt(document.getElementById(`denom-qty-${d}`)?.value) || 0;
            denomCounts[`b${d}`] = qty;
            totalCashInDrawer += (qty * d);
        });

        const floatInitial = parseFloat(document.getElementById("cash-float-initial")?.value) || 0;
        const actualPromptPay = parseFloat(document.getElementById("count-promptpay-actual")?.value) || 0;
        const onlineLineman = parseFloat(document.getElementById("online-sales-lineman")?.value) || 0;
        const onlineGov = parseFloat(document.getElementById("online-sales-gov")?.value) || 0;

        const totalExpenses = settlementExpenses.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);

        // Retrieve selected accounts
        const incomeSelect = document.getElementById("settle-select-income-bank");
        const destSelect = document.getElementById("settle-select-destination-bank");
        const shopAccounts = store.getShopBankAccounts ? store.getShopBankAccounts() : [];
        
        const incomeAccObj = shopAccounts.find(a => a.id === (incomeSelect ? incomeSelect.value : "")) || store.getDefaultIncomeAccount();
        const destAccObj = shopAccounts.find(a => a.id === (destSelect ? destSelect.value : "")) || store.getDefaultDestinationAccount();

        const curUser = store.getCurrentUser ? store.getCurrentUser() : null;
        const usernameVal = curUser ? curUser.email : "nimbuscoff@gmail.com";
        const dateStrVal = now.toLocaleDateString("th-TH");
        const timeStrVal = now.toLocaleTimeString("th-TH", { hour12: false });
        const settleId = "SETTLE-" + Date.now().toString().slice(-6);

        const posCash = parseFloat(document.getElementById("settle-pos-cash-revenue")?.textContent.replace(/[^0-9.]/g, '')) || 0;
        const posPromptPay = parseFloat(document.getElementById("settle-pos-promptpay-revenue")?.textContent.replace(/[^0-9.]/g, '')) || 0;
        const posOnline = parseFloat(document.getElementById("settle-pos-online-revenue")?.textContent.replace(/[^0-9.]/g, '')) || 0;
        const posTotal = parseFloat(document.getElementById("settle-pos-total-revenue")?.textContent.replace(/[^0-9.]/g, '')) || 0;

        // Construct 4 parts of accountingRows for "รายการบัญชี"
        const accountingRows = [];

        // 1. Row for In-Store Revenue (หน้าร้าน - รายรับ)
        accountingRows.push({
            date: dateStrVal,
            time: timeStrVal,
            uniqueId: settleId,
            docNumber: docNumber,
            title: "หน้าร้าน",
            category: "รายรับ",
            type: "รายได้หน้าร้าน",
            accountName: incomeAccObj ? incomeAccObj.accountName : "Nimbus Kbank",
            bankName: incomeAccObj ? incomeAccObj.bankName : "กสิกร",
            accountNumber: incomeAccObj ? incomeAccObj.accountNumber : "186-1-35369-5",
            destinationAccount: "",
            destinationAccountNumber: "",
            cashAmount: posCash,
            transferAmount: posPromptPay,
            notes: "ลงรายการจากหน้าร้าน",
            username: usernameVal,
            image: ""
        });

        // 2. Row for Transfer to Destination (โอนเข้าบัญชี - Auto)
        if (posPromptPay > 0) {
            accountingRows.push({
                date: dateStrVal,
                time: timeStrVal,
                uniqueId: settleId + "-TRF",
                docNumber: docNumber,
                title: "โอนเข้าบัญชี",
                category: "โอนเข้าบัญชี",
                type: "เงินโอน",
                accountName: incomeAccObj ? incomeAccObj.accountName : "Nimbus Kbank",
                bankName: incomeAccObj ? incomeAccObj.bankName : "กสิกร",
                accountNumber: incomeAccObj ? incomeAccObj.accountNumber : "186-1-35369-5",
                destinationAccount: destAccObj ? destAccObj.accountName : "MAKE by Kbank",
                destinationAccountNumber: destAccObj ? destAccObj.accountNumber : "186-1-35369-5",
                cashAmount: 0,
                transferAmount: posPromptPay,
                notes: "ลงรายการจากหน้าร้าน",
                username: usernameVal,
                image: ""
            });
        }

        // 3. Rows for In-Store Expenses (ค่าใช้จ่ายหน้าร้าน - รายจ่าย)
        if (settlementExpenses && settlementExpenses.length > 0) {
            settlementExpenses.forEach((exp, idx) => {
                const amt = parseFloat(exp.amount) || 0;
                if (amt > 0) {
                    accountingRows.push({
                        date: dateStrVal,
                        time: timeStrVal,
                        uniqueId: `${settleId}-EXP${idx + 1}`,
                        docNumber: docNumber,
                        title: `ค่าใช้จ่าย : ${exp.category || 'หน้าร้าน'}`,
                        category: "รายจ่าย",
                        type: "เงินสด",
                        accountName: "",
                        bankName: "",
                        accountNumber: "",
                        destinationAccount: "",
                        destinationAccountNumber: "",
                        cashAmount: amt,
                        transferAmount: 0,
                        notes: "ลงรายการจากหน้าร้าน",
                        username: usernameVal,
                        image: ""
                    });
                }
            });
        }

        // 4. Rows for Online Sales (Lineman & โครงการรัฐ - รายรับ)
        if (onlineLineman > 0) {
            accountingRows.push({
                date: dateStrVal,
                time: timeStrVal,
                uniqueId: settleId + "-LM",
                docNumber: docNumber,
                title: "ยอดขาย Lineman",
                category: "รายรับ",
                type: "เงินโอน",
                accountName: incomeAccObj ? incomeAccObj.accountName : "Nimbus Kbank",
                bankName: incomeAccObj ? incomeAccObj.bankName : "กสิกร",
                accountNumber: incomeAccObj ? incomeAccObj.accountNumber : "186-1-35369-5",
                destinationAccount: "",
                destinationAccountNumber: "",
                cashAmount: 0,
                transferAmount: onlineLineman,
                notes: "ลงรายการจากหน้าร้าน (ออนไลน์)",
                username: usernameVal,
                image: ""
            });
        }

        if (onlineGov > 0) {
            accountingRows.push({
                date: dateStrVal,
                time: timeStrVal,
                uniqueId: settleId + "-GOV",
                docNumber: docNumber,
                title: "ยอดขาย โครงการรัฐ",
                category: "รายรับ",
                type: "เงินโอน",
                accountName: incomeAccObj ? incomeAccObj.accountName : "Nimbus Kbank",
                bankName: incomeAccObj ? incomeAccObj.bankName : "กสิกร",
                accountNumber: incomeAccObj ? incomeAccObj.accountNumber : "186-1-35369-5",
                destinationAccount: "",
                destinationAccountNumber: "",
                cashAmount: 0,
                transferAmount: onlineGov,
                notes: "ลงรายการจากหน้าร้าน (ออนไลน์)",
                username: usernameVal,
                image: ""
            });
        }

        const netCashDepositVal = Math.max(0, totalCashInDrawer - floatInitial);
        const settlementObj = {
            id: settleId,
            docNumber: docNumber,
            timestamp: now.toISOString(),
            dateStr: dateStrVal,
            timeStr: timeStrVal,
            username: usernameVal,
            incomeAccount: incomeAccObj,
            destinationAccount: destAccObj,
            accountingRows: accountingRows,
            totalCashInDrawer,
            cashFloatInitial: floatInitial,
            netCashDeposit: netCashDepositVal,
            actualPromptPay,
            onlineSales: {
                lineman: onlineLineman,
                gov: onlineGov,
                total: onlineLineman + onlineGov
            },
            denomCounts,
            expenses: JSON.parse(JSON.stringify(settlementExpenses)),
            totalExpenses,
            posSnapshot: {
                totalRevenue: posTotal,
                cashRevenue: posCash,
                promptPayRevenue: posPromptPay,
                onlineRevenue: posOnline
            }
        };

        store.saveDailySettlement(settlementObj);

        // Mark current shift as closed (preserving startingFloat for next open)
        localStorage.setItem("NIMBUS_ACTIVE_SHIFT", JSON.stringify({
            isOpen: false,
            closedAt: now.toISOString(),
            startingFloat: floatInitial,
            lastSettlementId: settleId
        }));
        updateShiftBadgeUI();

        let cloudStatusLine = "💾 บันทึกลงเครื่องเรียบร้อย (ยังไม่ได้ตั้งค่า Google Sheets)";
        if (window.posGoogleSync && window.posGoogleSync.isConfigured()) {
            try {
                await window.posGoogleSync.syncDailySettlement(settlementObj);
                cloudStatusLine = "☁️ ซิงค์เข้า Google Sheets ('รายได้หน้าร้าน' & 'รายการบัญชี') สำเร็จ 100% ✅";
            } catch (err) {
                cloudStatusLine = "⚠️ บันทึกลงเครื่องแล้ว แต่ซิงค์ Google Sheets ไม่สำเร็จ: " + err.message;
            }
        }

        const totalRemit = netCashDepositVal + actualPromptPay;
        const summaryReport =
            `✅ ปิดกะและบันทึกยอดรายวันสำเร็จ! (${docNumber})\n` +
            `──────────────────────────\n` +
            `💵 เงินสดนับได้ในลิ้นชัก: ฿${totalCashInDrawer.toLocaleString(undefined, { minimumFractionDigits: 2 })}\n` +
            `🪙 หักเงินทอนตั้งต้นเปิดกะ: -฿${floatInitial.toLocaleString(undefined, { minimumFractionDigits: 2 })}\n` +
            `💰 ยอดเงินสดสุทธิที่ต้องนำส่ง: ฿${netCashDepositVal.toLocaleString(undefined, { minimumFractionDigits: 2 })}\n` +
            `📱 ยอดเงินโอน (PromptPay): ฿${actualPromptPay.toLocaleString(undefined, { minimumFractionDigits: 2 })}\n` +
            `🛵 ยอดขายออนไลน์เสริม: ฿${(onlineLineman + onlineGov).toLocaleString(undefined, { minimumFractionDigits: 2 })}\n` +
            `💸 ค่าใช้จ่ายหน้าร้าน: ฿${totalExpenses.toLocaleString(undefined, { minimumFractionDigits: 2 })}\n` +
            `──────────────────────────\n` +
            `🏦 รวมยอดนำส่ง (สดสุทธิ + โอน): ฿${totalRemit.toLocaleString(undefined, { minimumFractionDigits: 2 })}\n` +
            `${cloudStatusLine}`;

        if (window.showToast) window.showToast("✅ ปิดกะและบันทึกยอดรายวันเรียบร้อยแล้ว!", "success", 3500);
        alert(summaryReport);
        } catch (fatalSettleErr) {
            console.error("[Settlement] Save Error:", fatalSettleErr);
            alert("❌ เกิดข้อผิดพลาดในการบันทึกปิดยอด: " + (fatalSettleErr.message || fatalSettleErr));
        } finally {
            if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.innerHTML = origBtnHtml;
                refreshIcons();
            }
        }
    });

    // ----------------------------------------------------------------------
    // CUSTOMER LOYALTY & MEMBERSHIP MODULE
    // ----------------------------------------------------------------------
    let memberSearchQuery = "";
    let activeTargetOrderIdForMember = null; // null for cart, or orderId for success modal

    function maskPhoneNumber(phone) {
        if (!phone) return "-";
        const clean = phone.replace(/\D/g, "");
        if (clean.length >= 10) {
            const prefix = clean.substring(0, 3);
            const suffix = clean.substring(clean.length - 2);
            return `${prefix}-xxx-xx${suffix}`;
        } else if (clean.length >= 7) {
            const prefix = clean.substring(0, 3);
            const suffix = clean.substring(clean.length - 2);
            return `${prefix}-xxx-${suffix}`;
        }
        return phone;
    }

    function renderCartMemberBanner() {
        const banner = document.getElementById("cart-member-badge");
        if (!banner) return;

        if (store.cartMember) {
            const fullPhone = store.cartMember.phone || "-";
            banner.innerHTML = `
                <div class="cart-member-info">
                    <div class="cart-member-avatar">${store.cartMember.name ? store.cartMember.name.charAt(0) : '👤'}</div>
                    <div class="cart-member-details">
                        <span class="cart-member-name">👤 ${store.cartMember.name}</span>
                        <span class="cart-member-sub">📞 ${fullPhone} | แต้มสะสม: <strong class="pts-badge">${store.cartMember.points || 0} แต้ม</strong></span>
                    </div>
                </div>
                <button class="btn-remove-cart-member" id="btn-remove-cart-member" title="ยกเลิกสมาชิกจากบิลนี้">
                    <i data-lucide="x"></i>
                </button>
            `;
            banner.classList.remove("hidden");
            banner.querySelector("#btn-remove-cart-member")?.addEventListener("click", () => {
                store.clearCartMember();
            });
            refreshIcons();
        } else {
            banner.classList.add("hidden");
            banner.innerHTML = "";
        }
    }

    function renderCheckoutRedeemBox() {
        const parentBanner = document.getElementById("pay-total-display")?.parentElement;
        if (!parentBanner) return;

        let redeemBox = document.getElementById("checkout-redeem-container");
        if (!redeemBox) {
            redeemBox = document.createElement("div");
            redeemBox.id = "checkout-redeem-container";
            parentBanner.insertAdjacentElement("afterend", redeemBox);
        }
        redeemBox.innerHTML = "";

        const reqPoints = Number(store.loyaltySettings.redeemPoints || 10);
        const discountVal = Number(store.loyaltySettings.redeemDiscount || 70);
        const totals = store.getCartTotals();

        if (store.cartMember) {
            const hasPoints = Number(store.cartMember.points || 0) >= reqPoints;
            const hasItems = store.cart && store.cart.length > 0;
            const fullPhone = store.cartMember.phone || "-";

            let redeemActionHtml = "";
            if (hasPoints && hasItems) {
                const optionsHtml = [
                    `<option value="">-- เลือกเมนูที่จะใช้ ${reqPoints} แต้มลด (สูงสุด ฿${discountVal}) --</option>`,
                    ...store.cart.map(it => {
                        const cid = it.cartItemId || it.product.id;
                        const lineAmt = store.getItemUnitPrice(it) * Number(it.qty || 1);
                        const discPreview = Math.min(discountVal, lineAmt);
                        const selected = (store.isRedeemingPoints && store.redeemedCartItemId === cid) ? "selected" : "";
                        return `<option value="${cid}" ${selected}>${it.product.name} (ลด -฿${discPreview.toLocaleString()})</option>`;
                    })
                ].join("");
                redeemActionHtml = `
                    <select id="select-checkout-redeem-item" class="form-control form-control-sm" style="max-width: 260px; font-size: 0.82rem; font-weight: 700; color: #15803d; border: 1.5px solid #86efac; background: #ffffff;">
                        ${optionsHtml}
                    </select>
                `;
            } else if (!hasPoints) {
                redeemActionHtml = `<span class="text-muted text-sm" style="font-size: 0.8rem;">(แต้มไม่พอแลกส่วนลด — ต้องใช้ ${reqPoints} แต้ม)</span>`;
            }

            redeemBox.innerHTML = `
                <div class="checkout-redeem-box mt-2" style="background: linear-gradient(135deg, #f0fdf4 0%, #dcfce7 100%); border: 1.5px solid #86efac; border-radius: var(--radius-md); padding: 0.7rem 0.9rem; display: flex; align-items: center; justify-content: space-between; gap: 0.65rem; flex-wrap: wrap;">
                    <div class="checkout-member-chip" style="display: flex; align-items: center; gap: 0.65rem;">
                        <div style="width: 36px; height: 36px; border-radius: 50%; background-color: #16a34a; color: #ffffff; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 1rem; flex-shrink: 0;">👤</div>
                        <div style="display: flex; flex-direction: column;">
                            <div style="font-weight: 700; color: #14532d; font-size: 0.9rem; display: flex; align-items: center; gap: 0.4rem;">
                                <span>${store.cartMember.name}</span>
                                <span class="badge" style="background-color: #16a34a; color: #fff; font-size: 0.72rem; padding: 2px 7px; border-radius: 9999px;">${store.cartMember.points || 0} แต้ม</span>
                            </div>
                            <small style="color: #166534; font-weight: 600; margin-top: 1px;">📞 ${fullPhone}</small>
                        </div>
                    </div>
                    <div style="display: flex; align-items: center; gap: 0.5rem;">
                        ${redeemActionHtml}
                        <button type="button" class="btn-remove-cart-member" id="btn-remove-checkout-member" title="ยกเลิก/เปลี่ยนสมาชิก" style="background: rgba(239, 68, 68, 0.1); color: #ef4444; border: none; border-radius: 50%; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; cursor: pointer;">
                            <i data-lucide="x"></i>
                        </button>
                    </div>
                </div>
            `;
            redeemBox.querySelector("#select-checkout-redeem-item")?.addEventListener("change", (e) => {
                const chosenId = e.target.value;
                if (chosenId) {
                    store.isRedeemingPoints = true;
                    store.redeemedCartItemId = chosenId;
                } else {
                    store.isRedeemingPoints = false;
                    store.redeemedCartItemId = null;
                }
                store.notifyListeners();
                updateCheckoutTotalsDisplay();
            });
            redeemBox.querySelector("#btn-remove-checkout-member")?.addEventListener("click", () => {
                store.clearCartMember();
                renderCheckoutRedeemBox();
                updateCheckoutTotalsDisplay();
            });
            refreshIcons();
        } else {
            redeemBox.innerHTML = `
                <div style="display: flex; justify-content: flex-end; margin-top: 0.5rem;">
                    <button type="button" id="btn-checkout-member-search" class="btn btn-secondary btn-sm">
                        <i data-lucide="user-plus"></i> + ค้นหาสมาชิก / สะสมแต้ม
                    </button>
                </div>
            `;
            redeemBox.querySelector("#btn-checkout-member-search")?.addEventListener("click", () => {
                openMemberSearchModal();
            });
            refreshIcons();
        }
    }

    function updateCheckoutTotalsDisplay() {
        const totals = store.getCartTotals();
        const payTotalEl = document.getElementById("pay-total-display");
        const ppAmountEl = document.getElementById("pp-amount-display");
        const cardAmountEl = document.getElementById("card-amount-display");
        if (payTotalEl) payTotalEl.textContent = `฿${totals.grandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
        if (ppAmountEl) ppAmountEl.textContent = `฿${totals.grandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
        if (cardAmountEl) cardAmountEl.textContent = `฿${totals.grandTotal.toLocaleString(undefined, {minimumFractionDigits: 2})}`;
        updateSmartDenomButtons(totals.grandTotal);
        if (cashInput) {
            cashInput.value = totals.grandTotal;
            isCashInputNew = true;
            updateCashChangeDisplay();
        }
    }

    // Open Member Search Pop-up Modal (Pop-up 2 Columns)
    function openMemberSearchModal(targetOrderId = null) {
        activeTargetOrderIdForMember = targetOrderId;
        memberSearchQuery = "";

        const modal = document.getElementById("modal-search-member");
        const input = document.getElementById("input-member-search-query");
        const clearBtn = document.getElementById("btn-clear-member-search");

        if (input) input.value = "";
        if (clearBtn) clearBtn.classList.add("hidden");

        renderMemberSearchResults();

        if (modal) modal.classList.remove("hidden");
        if (input) input.focus();
    }

    // Render Member Search Results inside Pop-up Modal (Left Column — ONLY after typing/pressing digits!)
    function renderMemberSearchResults() {
        const container = document.getElementById("member-search-results-list");
        const countLabel = document.getElementById("member-search-count-label");
        if (!container) return;

        container.innerHTML = "";
        const q = (memberSearchQuery || "").trim();

        // Do NOT show member list until the user types or presses at least 1 character/digit
        if (!q) {
            if (countLabel) countLabel.textContent = "กรุณาพิมพ์ชื่อ หรือกดตัวเลขเบอร์โทรด้านขวาเพื่อค้นหา";
            container.innerHTML = `
                <div class="text-muted text-center py-5" style="opacity: 0.75;">
                    <i data-lucide="search" style="width: 36px; height: 36px; opacity: 0.35; margin-bottom: 0.5rem;"></i>
                    <p style="margin: 0; font-size: 0.88rem;">พิมพ์ชื่อ หรือกดตัวเลขเบอร์โทร (เช่น 0, 093, 4433, 3799)</p>
                </div>
            `;
            refreshIcons();
            return;
        }

        const results = store.searchMembers(q);
        if (countLabel) countLabel.textContent = `พบสมาชิกที่ตรงกัน (${results.length} รายชื่อ)`;

        if (results.length === 0) {
            container.innerHTML = `
                <div class="text-muted text-center py-4">
                    <i data-lucide="user-x" style="width: 36px; height: 36px; opacity: 0.4; margin-bottom: 0.5rem;"></i>
                    <p class="mb-2">ไม่พบสมาชิกที่ตรงกับ "${q}"</p>
                    <button type="button" id="btn-quick-add-member" class="btn btn-primary btn-sm">
                        <i data-lucide="user-plus"></i> + สมัครสมาชิก "${q}"
                    </button>
                </div>
            `;
            container.querySelector("#btn-quick-add-member")?.addEventListener("click", () => {
                openAddEditMemberModal(null, q);
            });
            refreshIcons();
            return;
        }

        results.forEach(mem => {
            const card = document.createElement("div");
            card.className = "member-result-card member-result-single-line";
            card.innerHTML = `
                <span class="mem-row-name" title="${mem.name}">${mem.name}</span>
                <span class="mem-row-phone">${mem.phone || "-"}</span>
                <span class="mem-row-pts">${mem.points || 0} แต้ม</span>
                <button type="button" class="btn btn-primary btn-xs mem-row-select-btn">เลือก</button>
            `;

            card.addEventListener("click", () => {
                if (activeTargetOrderIdForMember) {
                    store.attachMemberToCompletedOrder(activeTargetOrderIdForMember, mem.id);
                    const updatedOrder = store.orders.find(o => o.id === activeTargetOrderIdForMember);
                    if (updatedOrder) openSuccessModal(updatedOrder);
                    if (window.showToast) window.showToast(`บันทึกสมาชิก "${mem.name}" เข้าบิลเรียบร้อย`, "success");
                } else {
                    store.setCartMember(mem);
                    renderCheckoutRedeemBox();
                    updateCheckoutTotalsDisplay();
                    if (window.showToast) window.showToast(`เลือกลูกค้า "${mem.name}" เข้าในบิลเรียบร้อย`, "success");
                }
                const modal = document.getElementById("modal-search-member");
                if (modal) modal.classList.add("hidden");
            });

            container.appendChild(card);
        });

        refreshIcons();
    }

    // Touch Numpad and Search Input Handler for Member Lookup Modal
    const memSearchInput = document.getElementById("input-member-search-query");
    const memSearchClearBtn = document.getElementById("btn-clear-member-search");

    if (memSearchInput) {
        memSearchInput.addEventListener("input", (e) => {
            memberSearchQuery = e.target.value;
            if (memSearchClearBtn) memSearchClearBtn.classList.toggle("hidden", memberSearchQuery === "");
            renderMemberSearchResults();
        });
    }

    if (memSearchClearBtn) {
        memSearchClearBtn.addEventListener("click", () => {
            if (memSearchInput) memSearchInput.value = "";
            memberSearchQuery = "";
            memSearchClearBtn.classList.add("hidden");
            renderMemberSearchResults();
        });
    }

    document.querySelectorAll(".btn-mem-numpad").forEach(btn => {
        btn.addEventListener("click", () => {
            const numKey = btn.getAttribute("data-num");
            if (numKey === "clear") {
                memberSearchQuery = "";
            } else if (numKey === "backspace") {
                memberSearchQuery = memberSearchQuery.slice(0, -1);
            } else if (/^[0-9]$/.test(numKey)) {
                memberSearchQuery += numKey;
            }
            if (memSearchInput) memSearchInput.value = memberSearchQuery;
            if (memSearchClearBtn) memSearchClearBtn.classList.toggle("hidden", memberSearchQuery === "");
            renderMemberSearchResults();
        });
    });

    // Buttons opening Member Search Pop-up
    document.getElementById("btn-cart-add-member")?.addEventListener("click", () => {
        openMemberSearchModal(null);
    });

    document.getElementById("btn-open-add-member-from-lookup")?.addEventListener("click", () => {
        openAddEditMemberModal(null, memberSearchQuery);
    });

    // Open Member Add/Edit Modal
    function openAddEditMemberModal(member = null, prefillQuery = "") {
        const modal = document.getElementById("modal-member-form");
        const titleEl = document.getElementById("modal-member-form-title");
        const idInput = document.getElementById("mem-form-id");
        const nameInput = document.getElementById("mem-form-name");
        const phoneInput = document.getElementById("mem-form-phone");
        const pointsInput = document.getElementById("mem-form-points");

        if (member) {
            if (titleEl) titleEl.innerHTML = `<i data-lucide="edit-3"></i> แก้ไขข้อมูลสมาชิก`;
            if (idInput) idInput.value = member.id;
            if (nameInput) nameInput.value = member.name || "";
            if (phoneInput) phoneInput.value = member.phone || "";
            if (pointsInput) pointsInput.value = member.points || 0;
        } else {
            if (titleEl) titleEl.innerHTML = `<i data-lucide="user-plus"></i> สมัครสมาชิกใหม่`;
            if (idInput) idInput.value = "";
            if (/^[0-9]+$/.test(prefillQuery.trim())) {
                if (nameInput) nameInput.value = "";
                if (phoneInput) phoneInput.value = prefillQuery.trim();
            } else {
                if (nameInput) nameInput.value = prefillQuery.trim();
                if (phoneInput) phoneInput.value = "";
            }
            if (pointsInput) pointsInput.value = 0;
        }

        refreshIcons();
        if (modal) modal.classList.remove("hidden");
        if (nameInput && !nameInput.value) nameInput.focus();
        else if (phoneInput) phoneInput.focus();
    }

    // Save Member Form Submit
    document.getElementById("form-member-save")?.addEventListener("submit", (e) => {
        e.preventDefault();
        const id = document.getElementById("mem-form-id")?.value;
        const name = document.getElementById("mem-form-name")?.value;
        const phone = document.getElementById("mem-form-phone")?.value;
        const points = parseInt(document.getElementById("mem-form-points")?.value) || 0;

        const savedMem = store.saveMember({ id, name, phone, points });
        if (savedMem) {
            if (!id) {
                // If creating new member, select into cart automatically
                store.setCartMember(savedMem);
            }
            if (window.showToast) window.showToast(`บันทึกสมาชิก "${name}" เรียบร้อยแล้ว`, "success");
        }

        document.getElementById("modal-member-form")?.classList.add("hidden");
        document.getElementById("modal-search-member")?.classList.add("hidden");
    });

    // ----------------------------------------------------------------------
    // SETTINGS VIEW: MEMBER MANAGEMENT TABLE & LOYALTY RULES
    // ----------------------------------------------------------------------
    function renderMembersView() {
        renderLoyaltySettingsForm();
        renderMembersTable();
    }

    function renderLoyaltySettingsForm() {
        const enabledChk = document.getElementById("set-loyalty-enabled");
        const modeSelect = document.getElementById("set-loyalty-calc-mode");
        const amtInput = document.getElementById("set-loyalty-amount-per-point");
        const itemsInput = document.getElementById("set-loyalty-items-per-point");
        const reqPtsInput = document.getElementById("set-loyalty-redeem-points");
        const discAmtInput = document.getElementById("set-loyalty-redeem-discount");

        const groupAmt = document.getElementById("group-loyalty-amount");
        const groupItems = document.getElementById("group-loyalty-items");

        const earningCatsContainer = document.getElementById("loyalty-earning-categories-list");
        const redeemCatsContainer = document.getElementById("loyalty-redeem-categories-list");

        const s = store.loyaltySettings || {};

        if (enabledChk) enabledChk.checked = s.enabled !== false;
        if (modeSelect) modeSelect.value = s.calcMode || "item";
        if (amtInput) amtInput.value = s.amountPerPoint || 50;
        if (itemsInput) itemsInput.value = s.itemsPerPoint || 1;
        if (reqPtsInput) reqPtsInput.value = s.redeemPoints || 10;
        if (discAmtInput) discAmtInput.value = s.redeemDiscount || 70;

        if (modeSelect) {
            const isAmount = modeSelect.value === "amount";
            if (groupAmt) groupAmt.classList.toggle("hidden", !isAmount);
            if (groupItems) groupItems.classList.toggle("hidden", isAmount);
        }

        const categories = (store.categories || []).filter(c => c.id !== "cat_all");
        const selectedEarning = Array.isArray(s.earningCategories) ? s.earningCategories : ["cat_coffee", "cat_tea"];
        const selectedRedeem = Array.isArray(s.redeemCategories) ? s.redeemCategories : ["cat_coffee", "cat_tea"];

        // Render Earning Categories Checkboxes
        if (earningCatsContainer) {
            earningCatsContainer.innerHTML = "";
            categories.forEach(cat => {
                const isChecked = selectedEarning.includes(cat.id);
                const chip = document.createElement("label");
                chip.className = `loyalty-cat-chip ${isChecked ? 'selected' : ''}`;
                chip.innerHTML = `
                    <input type="checkbox" name="loyalty-earning-cat" value="${cat.id}" ${isChecked ? 'checked' : ''}>
                    <span>${cat.name}</span>
                `;
                chip.querySelector("input")?.addEventListener("change", (e) => {
                    chip.classList.toggle("selected", e.target.checked);
                });
                earningCatsContainer.appendChild(chip);
            });
        }

        // Render Redeeming Categories Checkboxes
        if (redeemCatsContainer) {
            redeemCatsContainer.innerHTML = "";
            categories.forEach(cat => {
                const isChecked = selectedRedeem.includes(cat.id);
                const chip = document.createElement("label");
                chip.className = `loyalty-cat-chip ${isChecked ? 'selected' : ''}`;
                chip.innerHTML = `
                    <input type="checkbox" name="loyalty-redeem-cat" value="${cat.id}" ${isChecked ? 'checked' : ''}>
                    <span>${cat.name}</span>
                `;
                chip.querySelector("input")?.addEventListener("change", (e) => {
                    chip.classList.toggle("selected", e.target.checked);
                });
                redeemCatsContainer.appendChild(chip);
            });
        }
    }

    document.getElementById("set-loyalty-calc-mode")?.addEventListener("change", (e) => {
        const isAmount = e.target.value === "amount";
        document.getElementById("group-loyalty-amount")?.classList.toggle("hidden", !isAmount);
        document.getElementById("group-loyalty-items")?.classList.toggle("hidden", isAmount);
    });

    // Quick selection buttons for Earning Categories
    document.getElementById("btn-earning-cats-drinks")?.addEventListener("click", () => {
        const isDrinkCat = (cat) => /coffee|tea|drink|เครื่องดื่ม|กาแฟ|ชา/i.test(cat.id + " " + cat.name);
        document.querySelectorAll('input[name="loyalty-earning-cat"]').forEach(cb => {
            const catObj = (store.categories || []).find(c => c.id === cb.value);
            const isMatch = catObj ? isDrinkCat(catObj) : false;
            cb.checked = isMatch;
            cb.closest(".loyalty-cat-chip")?.classList.toggle("selected", isMatch);
        });
    });

    document.getElementById("btn-earning-cats-all")?.addEventListener("click", () => {
        document.querySelectorAll('input[name="loyalty-earning-cat"]').forEach(cb => {
            cb.checked = true;
            cb.closest(".loyalty-cat-chip")?.classList.add("selected");
        });
    });

    // Quick selection buttons for Redeeming Categories
    document.getElementById("btn-redeem-cats-drinks")?.addEventListener("click", () => {
        const isDrinkCat = (cat) => /coffee|tea|drink|เครื่องดื่ม|กาแฟ|ชา/i.test(cat.id + " " + cat.name);
        document.querySelectorAll('input[name="loyalty-redeem-cat"]').forEach(cb => {
            const catObj = (store.categories || []).find(c => c.id === cb.value);
            const isMatch = catObj ? isDrinkCat(catObj) : false;
            cb.checked = isMatch;
            cb.closest(".loyalty-cat-chip")?.classList.toggle("selected", isMatch);
        });
    });

    document.getElementById("btn-redeem-cats-all")?.addEventListener("click", () => {
        document.querySelectorAll('input[name="loyalty-redeem-cat"]').forEach(cb => {
            cb.checked = true;
            cb.closest(".loyalty-cat-chip")?.classList.add("selected");
        });
    });

    document.getElementById("btn-save-loyalty-rules")?.addEventListener("click", (e) => {
        e.preventDefault();
        const enabled = document.getElementById("set-loyalty-enabled")?.checked;
        const calcMode = document.getElementById("set-loyalty-calc-mode")?.value || "item";
        const amountPerPoint = parseFloat(document.getElementById("set-loyalty-amount-per-point")?.value) || 50;
        const itemsPerPoint = parseInt(document.getElementById("set-loyalty-items-per-point")?.value) || 1;
        const redeemPoints = parseInt(document.getElementById("set-loyalty-redeem-points")?.value) || 10;
        const redeemDiscount = parseFloat(document.getElementById("set-loyalty-redeem-discount")?.value) || 70;

        // Collect Earning Categories
        const earningInputs = document.querySelectorAll('input[name="loyalty-earning-cat"]:checked');
        const earningCategories = Array.from(earningInputs).map(cb => cb.value);

        // Collect Redeeming Categories
        const redeemInputs = document.querySelectorAll('input[name="loyalty-redeem-cat"]:checked');
        const redeemCategories = Array.from(redeemInputs).map(cb => cb.value);

        store.saveLoyaltySettings({
            enabled,
            calcMode,
            amountPerPoint,
            itemsPerPoint,
            earningCategories,
            redeemPoints,
            redeemDiscount,
            redeemCategories
        });

        if (window.showToast) window.showToast("บันทึกเงื่อนไขสะสมแต้มและหมวดหมู่เรียบร้อยแล้ว", "success");
    });

    function renderMembersTable() {
        const tbody = document.getElementById("table-members-body");
        if (!tbody) return;

        tbody.innerHTML = "";

        const searchQuery = (document.getElementById("member-table-search-input")?.value || "").trim().toLowerCase();
        const sortMode = document.getElementById("member-table-sort-select")?.value || "newest";

        let members = store.getMembers();

        if (searchQuery) {
            members = members.filter(m => 
                (m.name && m.name.toLowerCase().includes(searchQuery)) ||
                (m.phone && m.phone.includes(searchQuery))
            );
        }

        // Sort members
        members.sort((a, b) => {
            if (sortMode === "points-desc") return (b.points || 0) - (a.points || 0);
            if (sortMode === "visits-desc") return (b.visitCount || 0) - (a.visitCount || 0);
            if (sortMode === "name-asc") return (a.name || "").localeCompare(b.name || "", "th");
            // newest
            return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
        });

        if (members.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" class="text-muted text-center py-4">ไม่พบข้อมูลสมาชิกในระบบ</td></tr>`;
            return;
        }

        members.forEach(mem => {
            const tr = document.createElement("tr");
            const firstDate = mem.createdAt ? new Date(mem.createdAt).toLocaleDateString("th-TH") : "-";
            const lastDate = mem.lastVisit ? new Date(mem.lastVisit).toLocaleDateString("th-TH") : "-";

            tr.innerHTML = `
                <td>
                    <div style="font-weight: 700; color: var(--text-main);">👤 ${mem.name}</div>
                </td>
                <td>
                    <span style="font-family: monospace; font-weight: 600;">📞 ${mem.phone}</span>
                </td>
                <td>${firstDate}</td>
                <td>${lastDate}</td>
                <td class="text-center">
                    <span class="badge badge-secondary">${mem.visitCount || 0} ครั้ง</span>
                </td>
                <td class="text-center">
                    <span class="badge badge-primary" style="font-size: 0.9rem; font-weight: 700;">${mem.points || 0} แต้ม</span>
                </td>
                <td class="text-right">
                    <button class="btn btn-secondary btn-sm btn-edit-mem" data-id="${mem.id}"><i data-lucide="edit"></i></button>
                    <button class="btn btn-danger btn-sm btn-del-mem" data-id="${mem.id}"><i data-lucide="trash-2"></i></button>
                </td>
            `;

            tr.querySelector(".btn-edit-mem")?.addEventListener("click", () => {
                openAddEditMemberModal(mem);
            });

            tr.querySelector(".btn-del-mem")?.addEventListener("click", () => {
                if (confirm(`คุณต้องการลบสมาชิก "${mem.name}" (${mem.phone}) หรือไม่?`)) {
                    store.deleteMember(mem.id);
                    if (window.showToast) window.showToast(`ลบสมาชิกเรียบร้อยแล้ว`, "success");
                }
            });

            tbody.appendChild(tr);
        });

        refreshIcons();
    }

    document.getElementById("member-table-search-input")?.addEventListener("input", () => {
        renderMembersTable();
    });

    document.getElementById("member-table-sort-select")?.addEventListener("change", () => {
        renderMembersTable();
    });

    document.getElementById("btn-add-member-main")?.addEventListener("click", () => {
        openAddEditMemberModal();
    });

    // ----------------------------------------------------------------------
    // 10. USER / CASHIER PROFILE & SWITCHER CONTROLLER
    // ----------------------------------------------------------------------
    function renderUserProfileNav() {
        const curUser = store.getCurrentUser ? store.getCurrentUser() : null;
        const avatarEl = document.getElementById("nav-user-avatar");
        const nameEl = document.getElementById("nav-user-name");
        
        if (avatarEl) avatarEl.textContent = curUser ? (curUser.avatar || "☕") : "☕";
        if (nameEl) nameEl.textContent = curUser ? (curUser.displayName || curUser.email) : "nimbuscoff@gmail.com";

        const userBadge = document.getElementById("settlement-user-badge");
        if (userBadge) {
            userBadge.innerHTML = `<i data-lucide="user"></i> ผู้บันทึก: ${curUser ? curUser.email : 'nimbuscoff@gmail.com'}`;
        }
        refreshIcons();
    }

    function openSwitchUserModal() {
        const modal = document.getElementById("modal-switch-user");
        const listContainer = document.getElementById("modal-users-list");
        if (!modal || !listContainer) return;

        const users = store.getUsers ? store.getUsers() : [];
        const curUser = store.getCurrentUser ? store.getCurrentUser() : null;
        listContainer.innerHTML = "";

        users.forEach(u => {
            const isCurrent = curUser && curUser.id === u.id;
            const item = document.createElement("div");
            item.className = `user-select-card ${isCurrent ? 'active' : ''}`;
            item.style.cssText = `display: flex; align-items: center; justify-content: space-between; padding: 0.75rem 1rem; border-radius: 8px; border: 1px solid ${isCurrent ? 'var(--primary)' : 'var(--border-color)'}; background: ${isCurrent ? 'rgba(79, 70, 229, 0.08)' : 'var(--bg-surface)'}; cursor: pointer; transition: all 0.2s ease;`;

            item.innerHTML = `
                <div style="display: flex; align-items: center; gap: 0.75rem;">
                    <span style="font-size: 1.5rem; line-height: 1;">${u.avatar || '👤'}</span>
                    <div>
                        <div style="font-weight: 700; font-size: 0.95rem;">${u.displayName || u.email} ${isCurrent ? '<span class="badge badge-primary text-xs" style="margin-left: 4px;">ผู้ใช้งานปัจจุบัน</span>' : ''}</div>
                        <div style="font-size: 0.78rem; color: var(--text-muted);">${u.email} • <span style="text-transform: capitalize;">${u.role || 'cashier'}</span></div>
                    </div>
                </div>
                <div>
                    ${isCurrent ? '<i data-lucide="check-circle" style="color: var(--primary);"></i>' : '<button type="button" class="btn btn-outline-primary btn-xs">เลือกผู้ใช้นี้</button>'}
                </div>
            `;

            item.addEventListener("click", () => {
                store.setCurrentUser(u.id);
                renderUserProfileNav();
                renderUsersTable();
                modal.classList.add("hidden");
                if (window.showToast) window.showToast(`สลับผู้ใช้งานเป็น: ${u.displayName || u.email} เรียบร้อย`, "success");
            });

            listContainer.appendChild(item);
        });

        modal.classList.remove("hidden");
        refreshIcons();
    }

    document.getElementById("btn-user-profile-nav")?.addEventListener("click", () => {
        openSwitchUserModal();
    });

    document.getElementById("btn-goto-manage-users")?.addEventListener("click", () => {
        document.getElementById("modal-switch-user")?.classList.add("hidden");
        switchView("view-settings");
        const tabBtn = document.querySelector('.settings-nav-btn[data-settings-tab="panel-users"]');
        if (tabBtn) tabBtn.click();
    });

    // ----------------------------------------------------------------------
    // 11. SHOP BANK ACCOUNTS MASTER CONTROLLER
    // ----------------------------------------------------------------------
    function renderShopBankAccountsView() {
        const tbody = document.getElementById("shop-bank-accounts-table-body");
        if (!tbody) return;
        tbody.innerHTML = "";

        const accounts = store.getShopBankAccounts ? store.getShopBankAccounts() : [];
        if (accounts.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted" style="padding: 2rem;">ยังไม่มีรายชื่อบัญชีธนาคารร้านค้า คลิกปุ่ม "+ เพิ่มบัญชีธนาคารร้าน" ด้านบน</td></tr>`;
            return;
        }

        accounts.forEach(acc => {
            const tr = document.createElement("tr");
            let badgeHtml = "";
            if (acc.isDefaultIncome) {
                badgeHtml += `<span class="badge badge-success" style="font-size: 0.72rem; margin-right: 4px;"><i data-lucide="check"></i> บัญชีรับเงินหน้าร้าน</span>`;
            }
            if (acc.isDefaultDestination) {
                badgeHtml += `<span class="badge badge-info" style="font-size: 0.72rem;"><i data-lucide="arrow-right-left"></i> บัญชีเงินสำรอง/โอนเข้า</span>`;
            }
            if (!badgeHtml) {
                badgeHtml = `<span class="badge badge-secondary" style="font-size: 0.72rem;">บัญชีทั่วไป</span>`;
            }

            tr.innerHTML = `
                <td><strong>${acc.accountName}</strong></td>
                <td><span class="badge badge-outline-primary">${acc.bankName}</span></td>
                <td><code style="font-size: 0.9rem; font-weight: 600;">${acc.accountNumber}</code></td>
                <td class="text-center">${badgeHtml}</td>
                <td class="text-xs text-muted">${acc.notes || "-"}</td>
                <td class="text-right">
                    <button type="button" class="btn btn-outline-secondary btn-xs btn-edit-bank" data-id="${acc.id}" title="แก้ไข"><i data-lucide="edit-2"></i></button>
                    <button type="button" class="btn btn-outline-danger btn-xs btn-del-bank" data-id="${acc.id}" title="ลบ"><i data-lucide="trash-2"></i></button>
                </td>
            `;

            tr.querySelector(".btn-edit-bank")?.addEventListener("click", () => openAddEditBankModal(acc.id));
            tr.querySelector(".btn-del-bank")?.addEventListener("click", () => {
                if (confirm(`คุณต้องการลบบัญชี "${acc.accountName}" หรือไม่?`)) {
                    store.deleteShopBankAccount(acc.id);
                    renderShopBankAccountsView();
                    renderSettlementView();
                    if (window.invoiceScannerApp) window.invoiceScannerApp.populateBankAccountsDropdown();
                    if (window.showToast) window.showToast("ลบบัญชีธนาคารเรียบร้อย", "success");
                }
            });

            tbody.appendChild(tr);
        });

        refreshIcons();
    }

    function openAddEditBankModal(accId = null) {
        const modal = document.getElementById("modal-shop-bank-account");
        const title = document.getElementById("modal-bank-title");
        const form = document.getElementById("form-shop-bank-account");
        if (!modal || !form) return;

        form.reset();
        document.getElementById("bank-form-id").value = accId || "";

        if (accId) {
            const accounts = store.getShopBankAccounts ? store.getShopBankAccounts() : [];
            const acc = accounts.find(a => a.id === accId);
            if (acc) {
                if (title) title.innerHTML = `<i data-lucide="edit" class="text-primary"></i> แก้ไขบัญชีธนาคารร้าน`;
                document.getElementById("bank-form-account-name").value = acc.accountName || "";
                document.getElementById("bank-form-bank-name").value = acc.bankName || "กสิกร";
                document.getElementById("bank-form-account-number").value = acc.accountNumber || "";
                document.getElementById("bank-form-notes").value = acc.notes || "";
                document.getElementById("bank-form-default-income").checked = !!acc.isDefaultIncome;
                document.getElementById("bank-form-default-destination").checked = !!acc.isDefaultDestination;
            }
        } else {
            if (title) title.innerHTML = `<i data-lucide="plus-circle" class="text-primary"></i> เพิ่มบัญชีธนาคารร้านใหม่`;
        }

        modal.classList.remove("hidden");
        refreshIcons();
    }

    document.getElementById("btn-add-shop-bank-modal")?.addEventListener("click", () => {
        openAddEditBankModal();
    });

    document.getElementById("form-shop-bank-account")?.addEventListener("submit", (e) => {
        e.preventDefault();
        const accId = document.getElementById("bank-form-id")?.value;
        const accountName = (document.getElementById("bank-form-account-name")?.value || "").trim();
        const bankName = document.getElementById("bank-form-bank-name")?.value || "กสิกร";
        const accountNumber = (document.getElementById("bank-form-account-number")?.value || "").trim();
        const notes = (document.getElementById("bank-form-notes")?.value || "").trim();
        const isDefaultIncome = document.getElementById("bank-form-default-income")?.checked || false;
        const isDefaultDestination = document.getElementById("bank-form-default-destination")?.checked || false;

        if (!accountName || !accountNumber) {
            if (window.showToast) window.showToast("กรุณากรอกชื่อของบัญชีและเลขที่บัญชี", "warning");
            return;
        }

        const bankRecord = {
            id: accId || ("bank_" + Date.now()),
            accountName,
            bankName,
            accountNumber,
            notes,
            isDefaultIncome,
            isDefaultDestination
        };

        store.saveShopBankAccount(bankRecord);
        renderShopBankAccountsView();
        renderSettlementView();
        if (window.invoiceScannerApp) window.invoiceScannerApp.populateBankAccountsDropdown();
        document.getElementById("modal-shop-bank-account")?.classList.add("hidden");
        if (window.showToast) window.showToast("บันทึกบัญชีธนาคารร้านเรียบร้อยแล้ว ✅", "success");
    });

    // ----------------------------------------------------------------------
    // 12. USERS & CASHIERS MANAGEMENT CONTROLLER
    // ----------------------------------------------------------------------
    function renderUsersView() {
        renderUsersTable();
    }

    function renderUsersTable() {
        const tbody = document.getElementById("users-table-body");
        if (!tbody) return;
        tbody.innerHTML = "";

        const users = store.getUsers ? store.getUsers() : [];
        const curUser = store.getCurrentUser ? store.getCurrentUser() : null;

        users.forEach((u, uIdx) => {
            const isCurrent = curUser && curUser.id === u.id;
            const tr = document.createElement("tr");
            const userCode = u.userCode ? String(u.userCode).padStart(2, "0") : String(uIdx + 1).padStart(2, "0");

            tr.innerHTML = `
                <td class="text-center" style="font-size: 1.35rem;">${u.avatar || '👤'}</td>
                <td class="text-center"><span class="badge badge-info font-mono" style="font-weight: 700; font-size: 0.9rem;">${userCode}</span></td>
                <td><strong>${u.email}</strong></td>
                <td>${u.displayName || '-'}</td>
                <td class="text-center"><span class="badge badge-secondary">${u.role || 'cashier'}</span></td>
                <td class="text-center">
                    ${isCurrent ? '<span class="badge badge-success"><i data-lucide="check"></i> ใช้งานอยู่</span>' : '<button type="button" class="btn btn-outline-primary btn-xs btn-switch-user" data-id="' + u.id + '">สลับมาใช้</button>'}
                </td>
                <td class="text-right">
                    <button type="button" class="btn btn-outline-secondary btn-xs btn-edit-user" data-id="${u.id}" title="แก้ไข"><i data-lucide="edit-2"></i></button>
                    ${users.length > 1 ? `<button type="button" class="btn btn-outline-danger btn-xs btn-del-user" data-id="${u.id}" title="ลบ"><i data-lucide="trash-2"></i></button>` : ''}
                </td>
            `;

            tr.querySelector(".btn-switch-user")?.addEventListener("click", () => {
                store.setCurrentUser(u.id);
                renderUserProfileNav();
                renderUsersTable();
                if (window.showToast) window.showToast(`สลับผู้ใช้งานเป็น: ${u.displayName || u.email} (รหัส ${userCode})`, "success");
            });

            tr.querySelector(".btn-edit-user")?.addEventListener("click", () => openAddEditUserModal(u.id));

            tr.querySelector(".btn-del-user")?.addEventListener("click", () => {
                if (confirm(`คุณต้องการลบผู้ใช้ "${u.email}" หรือไม่?`)) {
                    store.deleteUser(u.id);
                    renderUsersTable();
                    renderUserProfileNav();
                    if (window.showToast) window.showToast("ลบผู้ใช้งานเรียบร้อย", "success");
                }
            });

            tbody.appendChild(tr);
        });

        refreshIcons();
    }

    function openAddEditUserModal(userId = null) {
        const modal = document.getElementById("modal-user-account");
        const title = document.getElementById("modal-user-title");
        const form = document.getElementById("form-user-account");
        if (!modal || !form) return;

        form.reset();
        document.getElementById("user-form-id").value = userId || "";

        const users = store.getUsers ? store.getUsers() : [];

        if (userId) {
            const userIdx = users.findIndex(u => u.id === userId);
            const user = userIdx >= 0 ? users[userIdx] : null;
            if (user) {
                if (title) title.innerHTML = `<i data-lucide="edit" class="text-primary"></i> แก้ไขผู้ใช้งาน / แคชเชียร์`;
                document.getElementById("user-form-username").value = user.email || "";
                document.getElementById("user-form-display-name").value = user.displayName || "";
                const uCodeEl = document.getElementById("user-form-user-code");
                if (uCodeEl) uCodeEl.value = user.userCode ? parseInt(user.userCode, 10) : (userIdx + 1);
                document.getElementById("user-form-role").value = user.role || "cashier";
                document.getElementById("user-form-avatar").value = user.avatar || "☕";
                document.getElementById("user-form-pin").value = user.pin || "";
            }
        } else {
            if (title) title.innerHTML = `<i data-lucide="user-plus" class="text-primary"></i> เพิ่มผู้ใช้งานใหม่`;
            const uCodeEl = document.getElementById("user-form-user-code");
            if (uCodeEl) uCodeEl.value = users.length + 1;
        }

        modal.classList.remove("hidden");
        refreshIcons();
    }

    document.getElementById("btn-add-user-modal")?.addEventListener("click", () => {
        openAddEditUserModal();
    });

    document.getElementById("form-user-account")?.addEventListener("submit", (e) => {
        e.preventDefault();
        const userId = document.getElementById("user-form-id")?.value;
        const email = (document.getElementById("user-form-username")?.value || "").trim();
        const displayName = (document.getElementById("user-form-display-name")?.value || "").trim();
        const userCodeInput = document.getElementById("user-form-user-code")?.value;
        const userCode = userCodeInput ? String(Math.max(1, Math.min(99, Number(userCodeInput) || 1))).padStart(2, "0") : "01";
        const role = document.getElementById("user-form-role")?.value || "cashier";
        const avatar = document.getElementById("user-form-avatar")?.value || "☕";
        const pin = (document.getElementById("user-form-pin")?.value || "").trim();

        if (!email) {
            if (window.showToast) window.showToast("กรุณากรอก Username / Email", "warning");
            return;
        }

        const userRecord = {
            id: userId || ("user_" + Date.now()),
            userCode,
            email,
            displayName: displayName || email,
            role,
            avatar,
            pin
        };

        store.saveUser(userRecord);
        renderUsersTable();
        renderUserProfileNav();
        document.getElementById("modal-user-account")?.classList.add("hidden");
        if (window.showToast) window.showToast("บันทึกข้อมูลผู้ใช้งานเรียบร้อยแล้ว ✅", "success");
    });

    // ----------------------------------------------------------------------
    // MASTER RENDER ALL VIEWS (ACTIVE-VIEW-ONLY FOR 60FPS ON 4GB ANDROID POS)
    // ----------------------------------------------------------------------
    function renderAllViews() {
        renderUserProfileNav();

        const activeViewEl = document.querySelector(".app-view.view-active");
        const activeViewId = activeViewEl ? activeViewEl.id : "view-cashier";

        if (activeViewId === "view-cashier") {
            renderCategories();
            renderProductGrid();
            renderCart();

            const checkoutModalEl = document.getElementById("modal-checkout");
            if (checkoutModalEl && !checkoutModalEl.classList.contains("hidden")) {
                renderCheckoutRedeemBox();
                updateCheckoutTotalsDisplay();
            }
        } else if (activeViewId === "view-settings") {
            const activePanel = document.querySelector(".settings-panel.active");
            const panelId = activePanel ? activePanel.id : "";
            if (panelId === "panel-inventory") {
                renderInventoryView();
            } else if (panelId === "panel-history") {
                renderHistoryView();
            } else if (panelId === "panel-payment") {
                renderSettingsView();
            } else if (panelId === "panel-options") {
                renderProductOptionsView();
            } else if (panelId === "panel-settlement") {
                renderSettlementView();
            } else if (panelId === "panel-bank-accounts") {
                renderShopBankAccountsView();
            } else if (panelId === "panel-users") {
                renderUsersView();
            } else if (panelId === "panel-members") {
                renderMembersView();
            } else if (panelId === "panel-roster" && window.staffRosterManager) {
                window.staffRosterManager.render();
            } else if (panelId === "panel-staff" && window.staffManager) {
                window.staffManager.render();
            } else {
                renderInventoryView();
                renderSettingsView();
            }
        } else if (activeViewId === "view-invoices" || activeViewId === "view-invoice-scanner") {
            if (window.invoiceScannerApp) {
                if (typeof window.invoiceScannerApp.populateBankAccountsDropdown === "function") window.invoiceScannerApp.populateBankAccountsDropdown();
                if (typeof window.invoiceScannerApp.updatePaymentMethodUI === "function") window.invoiceScannerApp.updatePaymentMethodUI();
                if (typeof window.invoiceScannerApp.renderStats === "function") window.invoiceScannerApp.renderStats();
                if (typeof window.invoiceScannerApp.renderHistoryTable === "function") window.invoiceScannerApp.renderHistoryTable();
                if (typeof window.invoiceScannerApp.updateApiKeyStatusUI === "function") window.invoiceScannerApp.updateApiKeyStatusUI();
            }
        } else if (activeViewId === "view-accounting") {
            if (window.accountingLedgerApp) {
                if (typeof window.accountingLedgerApp.populateBankAccounts === "function") window.accountingLedgerApp.populateBankAccounts();
                if (typeof window.accountingLedgerApp.renderStats === "function") window.accountingLedgerApp.renderStats();
                if (typeof window.accountingLedgerApp.renderHistoryTable === "function") window.accountingLedgerApp.renderHistoryTable();
                if (typeof window.accountingLedgerApp.updateApiKeyStatusUI === "function") window.accountingLedgerApp.updateApiKeyStatusUI();
            }
        } else {
            // Fallback for any other view
            renderCategories();
            renderProductGrid();
            renderCart();
        }

        refreshIcons();
    }

    // -------------------------------------------------------------------------
    // FLOATING NOTEPAD CONTROLLER (TOPPEST LAYER & EDGE-DRAGGABLE SCRATCHPAD)
    // -------------------------------------------------------------------------
    function initFloatingNotepad() {
        const toggleBtn = document.getElementById("btn-toggle-floating-notepad");
        const modal = document.getElementById("floating-notepad-modal");
        const textarea = document.getElementById("floating-notepad-textarea");
        const header = document.getElementById("notepad-modal-header");
        const closeBtn = document.getElementById("btn-notepad-close");
        const clearBtn = document.getElementById("btn-notepad-clear");
        const copyBtn = document.getElementById("btn-notepad-copy");
        const charCount = document.getElementById("notepad-char-count");

        if (!toggleBtn || !modal || !textarea) return;

        // Restore saved icon position from localStorage
        function restoreIconPosition() {
            try {
                const saved = localStorage.getItem("pos_notepad_icon_pos");
                if (saved) {
                    const pos = JSON.parse(saved);
                    const isRight = pos.edge === "right";
                    if (isRight) {
                        toggleBtn.classList.add("dock-right");
                        toggleBtn.style.left = "auto";
                        toggleBtn.style.right = "0px";
                    } else {
                        toggleBtn.classList.remove("dock-right");
                        toggleBtn.style.right = "auto";
                        toggleBtn.style.left = "0px";
                    }

                    if (typeof pos.topRatio === "number") {
                        const calculatedTop = Math.max(15, Math.min(window.innerHeight - 70, pos.topRatio * window.innerHeight));
                        toggleBtn.style.top = `${calculatedTop}px`;
                    } else if (typeof pos.top === "number") {
                        const calculatedTop = Math.max(15, Math.min(window.innerHeight - 70, pos.top));
                        toggleBtn.style.top = `${calculatedTop}px`;
                    }
                }
            } catch (e) {
                console.warn("[FloatingNotepad] Failed to restore icon pos:", e);
            }
        }
        restoreIconPosition();

        function positionModalNextToIcon() {
            const btnRect = toggleBtn.getBoundingClientRect();
            const isRight = toggleBtn.classList.contains("dock-right");
            const modalWidth = modal.offsetWidth || 320;
            const modalHeight = modal.offsetHeight || 380;

            if (isRight) {
                modal.style.right = `${btnRect.width + 12}px`;
                modal.style.left = "auto";
            } else {
                modal.style.left = `${btnRect.width + 12}px`;
                modal.style.right = "auto";
            }

            let targetTop = btnRect.top - 20;
            targetTop = Math.max(15, Math.min(window.innerHeight - modalHeight - 15, targetTop));
            modal.style.top = `${targetTop}px`;
            modal.style.transform = "none";
        }

        function openNotepad() {
            // Guarantee fresh blank notepad on open
            textarea.value = "";
            if (charCount) charCount.textContent = "0 ตัวอักษร";
            positionModalNextToIcon();
            modal.classList.remove("hidden");
            toggleBtn.classList.add("active");
            setTimeout(() => {
                textarea.focus();
            }, 60);
            if (window.lucide && typeof window.lucide.createIcons === "function") {
                window.lucide.createIcons();
            }
        }

        function closeNotepad() {
            // Automatically clear text when folded/closed as requested!
            textarea.value = "";
            if (charCount) charCount.textContent = "0 ตัวอักษร";
            modal.classList.add("hidden");
            toggleBtn.classList.remove("active");
        }

        // Draggable Toggle Button along Screen Edges (Mouse & Touch)
        let isDraggingIcon = false;
        let hasMovedIcon = false;
        let startClientX = 0;
        let startClientY = 0;
        let startBtnTop = 0;
        let justDragged = false;

        function onDragStart(clientX, clientY) {
            isDraggingIcon = true;
            hasMovedIcon = false;
            startClientX = clientX;
            startClientY = clientY;
            const rect = toggleBtn.getBoundingClientRect();
            startBtnTop = rect.top;
        }

        function onDragMove(clientX, clientY) {
            if (!isDraggingIcon) return;
            const deltaX = clientX - startClientX;
            const deltaY = clientY - startClientY;
            const dist = Math.hypot(deltaX, deltaY);

            if (dist > 5) {
                hasMovedIcon = true;
                toggleBtn.classList.add("is-dragging");

                // Update vertical position along edge
                const btnHeight = toggleBtn.offsetHeight || 56;
                const newTop = Math.max(10, Math.min(window.innerHeight - btnHeight - 10, startBtnTop + deltaY));
                toggleBtn.style.top = `${newTop}px`;

                // Snap to left or right edge based on horizontal drag position
                if (clientX > window.innerWidth / 2) {
                    toggleBtn.classList.add("dock-right");
                    toggleBtn.style.left = "auto";
                    toggleBtn.style.right = "0px";
                } else {
                    toggleBtn.classList.remove("dock-right");
                    toggleBtn.style.right = "auto";
                    toggleBtn.style.left = "0px";
                }
            }
        }

        function onDragEnd() {
            if (!isDraggingIcon) return;
            isDraggingIcon = false;
            toggleBtn.classList.remove("is-dragging");

            if (hasMovedIcon) {
                justDragged = true;
                setTimeout(() => { justDragged = false; }, 100);

                // Save new edge & top position
                try {
                    const rect = toggleBtn.getBoundingClientRect();
                    const isRight = toggleBtn.classList.contains("dock-right");
                    const pos = {
                        edge: isRight ? "right" : "left",
                        top: Math.round(rect.top),
                        topRatio: rect.top / window.innerHeight
                    };
                    localStorage.setItem("pos_notepad_icon_pos", JSON.stringify(pos));
                } catch (e) {}

                // If modal is open, re-align it next to new icon position
                if (!modal.classList.contains("hidden")) {
                    positionModalNextToIcon();
                }
            }
        }

        // Mouse Drag Events for Icon
        toggleBtn.addEventListener("mousedown", (e) => {
            if (e.button !== 0) return;
            onDragStart(e.clientX, e.clientY);

            const onMouseMove = (ev) => onDragMove(ev.clientX, ev.clientY);
            const onMouseUp = () => {
                onDragEnd();
                window.removeEventListener("mousemove", onMouseMove);
                window.removeEventListener("mouseup", onMouseUp);
            };

            window.addEventListener("mousemove", onMouseMove);
            window.addEventListener("mouseup", onMouseUp);
        });

        // Touch Drag Events for Icon (Mobile & Tablet)
        toggleBtn.addEventListener("touchstart", (e) => {
            if (e.touches.length !== 1) return;
            const t = e.touches[0];
            onDragStart(t.clientX, t.clientY);
        }, { passive: true });

        toggleBtn.addEventListener("touchmove", (e) => {
            if (!isDraggingIcon || e.touches.length !== 1) return;
            const t = e.touches[0];
            onDragMove(t.clientX, t.clientY);
        }, { passive: true });

        toggleBtn.addEventListener("touchend", () => {
            onDragEnd();
        });

        // Toggle Click
        toggleBtn.addEventListener("click", (e) => {
            if (justDragged) {
                e.preventDefault();
                e.stopPropagation();
                return;
            }
            if (modal.classList.contains("hidden")) {
                openNotepad();
            } else {
                closeNotepad();
            }
        });

        if (closeBtn) {
            closeBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                closeNotepad();
            });
        }

        if (clearBtn) {
            clearBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                textarea.value = "";
                if (charCount) charCount.textContent = "0 ตัวอักษร";
                textarea.focus();
            });
        }

        if (copyBtn) {
            copyBtn.addEventListener("click", async (e) => {
                e.stopPropagation();
                const text = textarea.value;
                if (!text || !text.trim()) {
                    if (window.showToast) window.showToast("ยังไม่มีข้อความให้คัดลอก", "warning");
                    return;
                }
                try {
                    await navigator.clipboard.writeText(text);
                    if (window.showToast) window.showToast("คัดลอกข้อความโน้ตแล้ว", "success");
                } catch (err) {
                    textarea.select();
                    document.execCommand("copy");
                    if (window.showToast) window.showToast("คัดลอกข้อความโน้ตแล้ว", "success");
                }
            });
        }

        textarea.addEventListener("input", () => {
            if (charCount) {
                charCount.textContent = `${textarea.value.length} ตัวอักษร`;
            }
        });

        // Close on Escape key (Capture Phase to prioritize over background popups)
        window.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && !modal.classList.contains("hidden")) {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                closeNotepad();
            }
        }, true);

        // Drag-to-Move Header for Notepad Modal
        if (header) {
            let isDraggingModal = false;
            let startModalX = 0;
            let startModalY = 0;
            let initialModalLeft = 0;
            let initialModalTop = 0;

            function onModalDragStart(clientX, clientY) {
                isDraggingModal = true;
                const rect = modal.getBoundingClientRect();
                modal.style.transform = "none";
                modal.style.right = "auto";
                modal.style.left = `${rect.left}px`;
                modal.style.top = `${rect.top}px`;
                startModalX = clientX;
                startModalY = clientY;
                initialModalLeft = rect.left;
                initialModalTop = rect.top;
                document.body.style.userSelect = "none";
            }

            function onModalDragMove(clientX, clientY) {
                if (!isDraggingModal) return;
                const deltaX = clientX - startModalX;
                const deltaY = clientY - startModalY;
                const newLeft = Math.max(10, Math.min(window.innerWidth - modal.offsetWidth - 10, initialModalLeft + deltaX));
                const newTop = Math.max(10, Math.min(window.innerHeight - modal.offsetHeight - 10, initialModalTop + deltaY));
                modal.style.left = `${newLeft}px`;
                modal.style.top = `${newTop}px`;
            }

            function onModalDragEnd() {
                if (isDraggingModal) {
                    isDraggingModal = false;
                    document.body.style.userSelect = "";
                }
            }

            header.addEventListener("mousedown", (e) => {
                if (e.target.closest("button") || e.button !== 0) return;
                onModalDragStart(e.clientX, e.clientY);

                const onMove = (ev) => onModalDragMove(ev.clientX, ev.clientY);
                const onUp = () => {
                    onModalDragEnd();
                    window.removeEventListener("mousemove", onMove);
                    window.removeEventListener("mouseup", onUp);
                };

                window.addEventListener("mousemove", onMove);
                window.addEventListener("mouseup", onUp);
            });

            header.addEventListener("touchstart", (e) => {
                if (e.target.closest("button") || e.touches.length !== 1) return;
                const t = e.touches[0];
                onModalDragStart(t.clientX, t.clientY);
            }, { passive: true });

            header.addEventListener("touchmove", (e) => {
                if (!isDraggingModal || e.touches.length !== 1) return;
                const t = e.touches[0];
                onModalDragMove(t.clientX, t.clientY);
            }, { passive: true });

            header.addEventListener("touchend", () => {
                onModalDragEnd();
            });
        }
    }
    window.initFloatingNotepad = initFloatingNotepad;

    // Startup Init
    initClock();
    if (window.staffRosterManager) window.staffRosterManager.init();
    if (window.staffManager) window.staffManager.init();
    if (window.invoiceScannerApp) window.invoiceScannerApp.init();
    if (window.accountingLedgerApp) window.accountingLedgerApp.init();
    initFloatingNotepad();
    renderAllViews();
    restoreActiveView();
});
