/* ==========================================================================
   SMART POS - UI CUSTOMIZATION ENGINE (โหมดปรับแต่ง UI อิสระ)
   ========================================================================== */

class UIEditorEngine {
    constructor() {
        this.STORAGE_KEY = "SMART_POS_UI_CUSTOMIZATION_V1";
        this.isEditMode = false;
        
        // Active selections & configs
        this.selectedElement = null;
        this.originalContent = null;
        this.customizations = {
            elements: {},     // [selector/id]: { text, fontSize, textColor, bgColor, icon, dropdownGroup }
            productOrder: [], // custom product grid order
            dropdowns: {}     // [dropdownId]: [childElementIds]
        };

        this.init();
    }

    init() {
        this.loadCustomizations();
        document.addEventListener("DOMContentLoaded", () => {
            this.bindEvents();
            this.applySavedCustomizations();
        });
    }

    loadCustomizations() {
        const saved = localStorage.getItem(this.STORAGE_KEY);
        if (saved) {
            try {
                this.customizations = JSON.parse(saved);
            } catch (e) {
                console.error("Failed to parse UI customizations", e);
            }
        }
    }

    saveCustomizations() {
        localStorage.setItem(this.STORAGE_KEY, JSON.stringify(this.customizations));
        this.applySavedCustomizations();
    }

    // ----------------------------------------------------------------------
    // 1. EDIT MODE TOGGLING & TOP FLOATING BAR
    // ----------------------------------------------------------------------
    toggleEditMode(enable) {
        this.isEditMode = enable !== undefined ? enable : !this.isEditMode;
        
        const body = document.body;
        const floatingBar = document.getElementById("edit-mode-bar");

        if (this.isEditMode) {
            body.classList.add("edit-mode-active");
            if (floatingBar) floatingBar.classList.remove("hidden");
            if (window.renderProductGrid) window.renderProductGrid();
            if (window.renderCategories) window.renderCategories();
            this.enableEditableElements();
            this.renderGhostGrid();
            this.autoExpandDropdowns(true);
        } else {
            body.classList.remove("edit-mode-active");
            if (floatingBar) floatingBar.classList.add("hidden");
            this.deselectCurrentElement();
            this.disableEditableElements();
            this.removeGhostGrid();
            this.autoExpandDropdowns(false);
            if (window.renderProductGrid) window.renderProductGrid();
            if (window.renderCategories) window.renderCategories();
        }
    }

    // Mark interactive elements with .ui-editable (Blue border)
    enableEditableElements() {
        const selectors = [
            ".category-chip",
            ".product-card"
        ];

        selectors.forEach(sel => {
            document.querySelectorAll(sel).forEach((el, index) => {
                // Ignore system toolbar controls, modals, and explicitly uneditable elements
                if (
                    el.closest("#edit-mode-bar") || 
                    el.closest(".modal-backdrop") || 
                    el.closest(".modal-dialog") || 
                    el.getAttribute("data-uneditable") === "true"
                ) {
                    return;
                }

                if (!el.hasAttribute("data-ui-id")) {
                    const uniqueId = el.id || `ui_el_${sel.replace(/[^a-zA-Z0-9]/g, '_')}_${index}`;
                    el.setAttribute("data-ui-id", uniqueId);
                }
                
                // Add Blue Editable Border Class
                el.classList.add("ui-editable");

                // Remove existing click handlers if any to attach edit handler
                el.addEventListener("click", this.handleElementClick, true);
            });
        });
    }

    disableEditableElements() {
        document.querySelectorAll(".ui-editable").forEach(el => {
            el.classList.remove("ui-editable", "ui-editing-selected", "ui-editable-error");
            el.removeEventListener("click", this.handleElementClick, true);
        });
    }

    handleElementClick = (e) => {
        if (!this.isEditMode) return;

        e.preventDefault();
        e.stopPropagation();

        const el = e.currentTarget;

        // Check if element can be edited
        if (el.classList.contains("disabled") || el.getAttribute("data-uneditable") === "true") {
            el.classList.add("ui-editable-error");
            setTimeout(() => el.classList.remove("ui-editable-error"), 1500);
            return;
        }

        // Deselect previous
        this.deselectCurrentElement();

        // Select Current (Green Border)
        this.selectedElement = el;
        this.selectedElement.classList.add("ui-editing-selected");

        // Open Inspector Modal
        this.openInspectorModal(el);
    };

    deselectCurrentElement() {
        if (this.selectedElement) {
            this.selectedElement.classList.remove("ui-editing-selected");
            this.selectedElement = null;
        }
    }

    // Auto expand dropdowns in edit mode so child buttons show blue borders
    autoExpandDropdowns(expand) {
        document.querySelectorAll(".pos-dropdown").forEach(dropdown => {
            if (expand) {
                dropdown.classList.add("expanded-in-edit-mode");
            } else {
                dropdown.classList.remove("expanded-in-edit-mode");
            }
        });
    }

    // ----------------------------------------------------------------------
    // 2. GHOST GRID SLOTS FOR MENU DRAG & DROP (32 SLOTS SYSTEM)
    // ----------------------------------------------------------------------
    renderGhostGrid() {
        const grid = document.getElementById("product-grid");
        if (!grid) return;

        // Make all 32 cards (products + empty slots) draggable and swappable in edit mode
        grid.querySelectorAll(".product-card").forEach(card => {
            card.setAttribute("draggable", "true");
            card.addEventListener("dragstart", (e) => {
                e.dataTransfer.setData("text/plain", card.getAttribute("data-ui-id"));
            });
            card.addEventListener("dragover", (e) => e.preventDefault());
            card.addEventListener("drop", (e) => this.handleGridDrop(e, card));
        });

        if (window.lucide) window.lucide.createIcons();
    }

    removeGhostGrid() {
        const grid = document.getElementById("product-grid");
        if (grid) {
            grid.querySelectorAll(".product-card").forEach(card => card.removeAttribute("draggable"));
        }
    }

    handleGridDrop(e, targetEl) {
        e.preventDefault();
        const sourceId = e.dataTransfer.getData("text/plain");
        if (!sourceId) return;

        const sourceEl = document.querySelector(`[data-ui-id="${sourceId}"]`);
        if (sourceEl && targetEl && sourceEl !== targetEl) {
            const grid = document.getElementById("product-grid");
            grid.insertBefore(sourceEl, targetEl);
            
            // Save product order to posStore
            this.saveGridProductOrder();

            // Visual feedback green flash
            sourceEl.classList.add("ui-editing-selected");
            setTimeout(() => sourceEl.classList.remove("ui-editing-selected"), 800);
        }
    }

    saveGridProductOrder() {
        const grid = document.getElementById("product-grid");
        if (!grid || !window.posStore) return;

        const newOrderProductIds = [];
        grid.querySelectorAll(".product-card[data-ui-id]").forEach(card => {
            const uiId = card.getAttribute("data-ui-id");
            if (uiId && uiId.startsWith("prod_card_")) {
                const prodId = uiId.replace("prod_card_", "");
                newOrderProductIds.push(prodId);
            }
        });

        if (newOrderProductIds.length > 0) {
            const productMap = new Map(window.posStore.products.map(p => [p.id, p]));
            const reordered = [];
            
            newOrderProductIds.forEach(id => {
                if (productMap.has(id)) {
                    reordered.push(productMap.get(id));
                    productMap.delete(id);
                }
            });
            
            // Append any remaining products not in grid
            productMap.forEach(p => reordered.push(p));

            window.posStore.products = reordered;
            window.posStore.save();
        }
    }

    // ----------------------------------------------------------------------
    // 3. PROPERTY INSPECTOR MODAL
    // ----------------------------------------------------------------------
    openInspectorModal(el) {
        const modal = document.getElementById("modal-ui-inspector");
        if (!modal) return;

        const uiId = el.getAttribute("data-ui-id");
        const existingConfig = this.customizations.elements[uiId] || {};

        // Fill current values
        const labelInput = document.getElementById("insp-text-label");
        const fontSizeInput = document.getElementById("insp-font-size");
        const fontSizeValue = document.getElementById("insp-font-size-val");
        const textColorInput = document.getElementById("insp-text-color");
        const bgColorInput = document.getElementById("insp-bg-color");

        if (labelInput) labelInput.value = existingConfig.text || el.textContent.trim();
        
        const currentFontSize = parseInt(window.getComputedStyle(el).fontSize) || 16;
        if (fontSizeInput) fontSizeInput.value = existingConfig.fontSize || currentFontSize;
        if (fontSizeValue) fontSizeValue.textContent = `${fontSizeInput.value}px`;

        if (textColorInput) textColorInput.value = existingConfig.textColor || "#1e293b";
        if (bgColorInput) bgColorInput.value = existingConfig.bgColor || "#ffffff";

        // Render 100 Icon Picker Grid
        this.renderIconPickerGrid(existingConfig.icon);

        modal.classList.remove("hidden");
    }

    renderIconPickerGrid(selectedIconEmoji) {
        const container = document.getElementById("icon-picker-grid");
        const categoryFilter = document.getElementById("icon-picker-cat");
        const searchInput = document.getElementById("icon-picker-search");
        if (!container) return;

        const render = () => {
            container.innerHTML = "";
            const cat = categoryFilter ? categoryFilter.value : "all";
            const search = searchInput ? searchInput.value.toLowerCase() : "";

            const filtered = SYSTEM_ICONS_100.filter(ic => {
                const matchCat = cat === "all" || ic.category === cat;
                const matchSearch = search === "" || ic.name.includes(search) || ic.keywords.includes(search);
                return matchCat && matchSearch;
            });

            filtered.forEach(ic => {
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = `icon-picker-item ${ic.emoji === selectedIconEmoji ? 'selected' : ''}`;
                btn.innerHTML = `<span class="emoji-lg">${ic.emoji}</span><small>${ic.name}</small>`;
                btn.title = ic.name;

                btn.addEventListener("click", () => {
                    container.querySelectorAll(".icon-picker-item").forEach(b => b.classList.remove("selected"));
                    btn.classList.add("selected");
                    btn.setAttribute("data-selected-emoji", ic.emoji);
                    document.getElementById("insp-selected-icon").value = ic.emoji;
                });

                container.appendChild(btn);
            });
        };

        if (categoryFilter) categoryFilter.onchange = render;
        if (searchInput) searchInput.oninput = render;

        render();
    }

    applyInspectorChanges() {
        if (!this.selectedElement) return;

        const el = this.selectedElement;
        const uiId = el.getAttribute("data-ui-id");

        const text = document.getElementById("insp-text-label").value;
        const fontSize = document.getElementById("insp-font-size").value;
        const textColor = document.getElementById("insp-text-color").value;
        const bgColor = document.getElementById("insp-bg-color").value;
        const selectedIcon = document.getElementById("insp-selected-icon").value;
        const convertDropdown = document.getElementById("insp-convert-dropdown")?.checked;

        // If element is a product card, persist name and icon into posStore
        if (uiId && uiId.startsWith("prod_card_") && window.posStore) {
            const prodId = uiId.replace("prod_card_", "");
            const prod = window.posStore.products.find(p => p.id === prodId);
            if (prod) {
                if (text) prod.name = text;
                if (selectedIcon) prod.icon = selectedIcon;
                window.posStore.save();
                if (window.renderProductGrid) window.renderProductGrid();
            }
        }

        // Apply immediately to DOM
        this.applySingleElementCustomization(el, this.customizations.elements[uiId]);

        // Close Inspector
        document.getElementById("modal-ui-inspector").classList.add("hidden");
    }

    saveCustomizations() {
        this.saveGridProductOrder();
        localStorage.setItem(this.storageKey, JSON.stringify(this.customizations));
    }

    applySingleElementCustomization(el, config) {
        if (!config) return;

        if (config.text) {
            // Preserve child icon if present
            const iconEl = el.querySelector("i, .card-icon, .emoji-lg");
            if (iconEl && config.icon) {
                iconEl.outerHTML = `<span class="emoji-lg">${config.icon}</span>`;
            } else if (config.icon) {
                el.innerHTML = `<span class="emoji-lg">${config.icon}</span> ${config.text}`;
            } else {
                const textSpan = el.querySelector("span") || el;
                textSpan.textContent = config.text;
            }
        }

        if (config.fontSize) el.style.fontSize = `${config.fontSize}px`;
        if (config.textColor) el.style.color = config.textColor;
        if (config.bgColor) el.style.backgroundColor = config.bgColor;

        if (config.convertDropdown) {
            el.classList.add("pos-dropdown");
        }
    }

    applySavedCustomizations() {
        Object.keys(this.customizations.elements).forEach(uiId => {
            const el = document.querySelector(`[data-ui-id="${uiId}"]`);
            if (el) {
                this.applySingleElementCustomization(el, this.customizations.elements[uiId]);
            }
        });
    }

    // ----------------------------------------------------------------------
    // 4. SAVE CONFIRMATION MODAL & EVENT BINDINGS
    // ----------------------------------------------------------------------
    bindEvents() {
        // Toggle Edit Mode Button on Navbar
        const toggleBtn = document.getElementById("btn-toggle-edit-mode");
        if (toggleBtn) {
            toggleBtn.addEventListener("click", () => {
                this.toggleEditMode();
            });
        }

        // Floating Bar Save & Cancel
        document.getElementById("btn-edit-save")?.addEventListener("click", () => {
            document.getElementById("modal-confirm-save")?.classList.remove("hidden");
        });

        document.getElementById("btn-edit-cancel")?.addEventListener("click", () => {
            if (confirm("ยกเลิกการปรับแต่ง UI ทั้งหมดที่ยังไม่ได้บันทึก?")) {
                this.toggleEditMode(false);
            }
        });

        // Save Confirmation Modal YES / NO
        document.getElementById("btn-save-confirm-yes")?.addEventListener("click", () => {
            this.saveCustomizations();
            document.getElementById("modal-confirm-save")?.classList.add("hidden");
            this.toggleEditMode(false);
            showToast("บันทึกเรียบร้อย", "success", 2000);
        });

        document.getElementById("btn-save-confirm-no")?.addEventListener("click", () => {
            document.getElementById("modal-confirm-save")?.classList.add("hidden");
        });

        // Apply Inspector Changes
        document.getElementById("btn-apply-inspector")?.addEventListener("click", () => {
            this.applyInspectorChanges();
        });

        // Font size slider sync
        const fontSizeSlider = document.getElementById("insp-font-size");
        if (fontSizeSlider) {
            fontSizeSlider.addEventListener("input", (e) => {
                document.getElementById("insp-font-size-val").textContent = `${e.target.value}px`;
            });
        }
    }
}

// Global Toast Notification Helper (Bottom-Left Non-Blocking auto dismiss)
function showToast(message, type = "success", duration = 2500) {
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
        if (toast.parentNode) {
            toast.remove();
        }
    }, duration);
}

window.showToast = showToast;
window.uiEditorEngine = new UIEditorEngine();
