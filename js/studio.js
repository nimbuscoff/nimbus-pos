/* ==========================================================================
   SMART POS STUDIO - LIVE CUSTOMIZER ENGINE (studio.js)
   Table-driven settings editor with real-time preview, preset management,
   and one-click POS deployment.
   ========================================================================== */

(function () {
    // -------------------------------------------------------------------------
    // 1. CONFIGURATION SCHEMA DEFINITION
    // -------------------------------------------------------------------------
    const SETTING_DEFINITIONS = [
        // Category 1: Shop & General Info
        {
            key: "shop_name",
            category: "general",
            categoryName: "🏪 ข้อมูลร้าน",
            label: "ชื่อร้านค้า (Shop Name)",
            desc: "แสดงบนแถบ Navigation Bar ด้านบน และหัวใบเสร็จ",
            type: "text",
            defaultValue: "Smart Café & Roastery"
        },
        {
            key: "shop_branch",
            category: "general",
            categoryName: "🏪 ข้อมูลร้าน",
            label: "ชื่อสาขา (Branch Name)",
            desc: "ระบุสาขา เช่น สาขา 1 หรือ สาขาสุขุมวิท 21",
            type: "text",
            defaultValue: "สาขา สุขุมวิท ซอย 21"
        },
        {
            key: "shop_phone",
            category: "general",
            categoryName: "🏪 ข้อมูลร้าน",
            label: "เบอร์โทรศัพท์ติดต่อ",
            desc: "พิมพ์ลงบนใบเสร็จสำหรับติดต่อร้านค้า",
            type: "text",
            defaultValue: "02-123-4567"
        },
        {
            key: "shop_tax_id",
            category: "general",
            categoryName: "🏪 ข้อมูลร้าน",
            label: "เลขประจำตัวผู้เสียภาษี (Tax ID)",
            desc: "เลขประจำตัวผู้เสียภาษี 13 หลักของนิติบุคคลหรือบุคคลธรรมดา",
            type: "text",
            defaultValue: "0105562012345"
        },

        // Category 2: Theme & Visual Ergonomics
        {
            key: "theme_mode",
            category: "theme",
            categoryName: "🎨 ธีม & สี",
            label: "โหมดการแสดงผล (Theme Mode)",
            desc: "สลับระหว่างพื้นหลังสว่างและโหมดมืดถนอมสายตา",
            type: "select",
            options: [
                { value: "light", label: "☀️ โหมดสว่าง (Light Mode)" },
                { value: "dark", label: "🌙 โหมดมืด (Dark Mode)" }
            ],
            defaultValue: "light"
        },
        {
            key: "theme_primary",
            category: "theme",
            categoryName: "🎨 ธีม & สี",
            label: "สีหลักประจำร้าน (Primary Brand Color)",
            desc: "สีปุ่มหลัก, สียอดรวม, และสีเน้นของระบบ",
            type: "color",
            defaultValue: "#4f46e5"
        },
        {
            key: "theme_radius",
            category: "theme",
            categoryName: "🎨 ธีม & สี",
            label: "ความโค้งมนของปุ่มและการ์ด (Border Radius)",
            desc: "ระดับความกลมของมุมปุ่มและการ์ดสินค้าหน้าร้าน",
            type: "select",
            options: [
                { value: "6px", label: "เฉียบคม (Sharp - 6px)" },
                { value: "12px", label: "โค้งมาตรฐาน (Modern - 12px)" },
                { value: "18px", label: "โค้งมนนุ่มนวล (Soft - 18px)" },
                { value: "24px", label: "ทรงแคปซูล (Pill - 24px)" }
            ],
            defaultValue: "12px"
        },

        // Category 3: Receipt & Printing
        {
            key: "receipt_paper_width",
            category: "receipt",
            categoryName: "🧾 ใบเสร็จ",
            label: "ขนาดหน้ากระดาษใบเสร็จ",
            desc: "รองรับเครื่องพิมพ์สลิปความร้อนทั้งสองมาตรฐาน",
            type: "select",
            options: [
                { value: "80mm", label: "กระดาษมาตรฐาน 80 มม. (80mm Wide)" },
                { value: "58mm", label: "กระดาษพกพา 58 มม. (58mm Compact)" }
            ],
            defaultValue: "80mm"
        },
        {
            key: "receipt_footer_msg",
            category: "receipt",
            categoryName: "🧾 ใบเสร็จ",
            label: "ข้อความขอบคุณท้ายใบเสร็จ",
            desc: "คำอวยพรหรือหมายเหตุสำคัญท้ายสลิป",
            type: "text",
            defaultValue: "ขอบคุณที่มาอุดหนุน โอกาสหน้าเชิญใหม่นะคะ ✨"
        },
        {
            key: "receipt_show_qr",
            category: "receipt",
            categoryName: "🧾 ใบเสร็จ",
            label: "พิมพ์ QR Code พร้อมเพย์ท้ายสลิป",
            desc: "เปิด/ปิด การแสดง QR Code สำหรับลูกค้าสแกนตรวจสอบหรือจ่ายเงิน",
            type: "switch",
            defaultValue: true
        },
        {
            key: "receipt_show_tax",
            category: "receipt",
            categoryName: "🧾 ใบเสร็จ",
            label: "แสดงการแจกแจง VAT แยกบรรทัด",
            desc: "พิมพ์ยอดฐานภาษีและจำนวนเงินภาษีมูลค่าเพิ่มแยกต่างหาก",
            type: "switch",
            defaultValue: true
        },

        // Category 4: Payment & PromptPay
        {
            key: "promptpay_id",
            category: "payment",
            categoryName: "💳 การเงิน/ชำระ",
            label: "หมายเลขพร้อมเพย์รับเงิน (PromptPay ID)",
            desc: "เบอร์โทรศัพท์ (10 หลัก) หรือเลขประจำตัวประชาชน/นิติบุคคล (13 หลัก)",
            type: "text",
            defaultValue: "0812345678"
        },
        {
            key: "promptpay_name",
            category: "payment",
            categoryName: "💳 การเงิน/ชำระ",
            label: "ชื่อบัญชีพร้อมเพย์ (Account Name)",
            desc: "ชื่อเจ้าของบัญชีสำหรับให้ลูกค้าตรวจสอบก่อนโอน",
            type: "text",
            defaultValue: "Smart Café & Roastery"
        },

        // Category 5: Tax & Service Charges
        {
            key: "vat_enabled",
            category: "tax",
            categoryName: "📊 ภาษี/ค่าบริการ",
            label: "เปิดใช้งานระบบภาษีมูลค่าเพิ่ม (VAT)",
            desc: "คำนวณและแสดงผล VAT ในตะกร้าสินค้าและการคิดเงิน",
            type: "switch",
            defaultValue: true
        },
        {
            key: "vat_rate",
            category: "tax",
            categoryName: "📊 ภาษี/ค่าบริการ",
            label: "อัตราภาษีมูลค่าเพิ่ม VAT (%)",
            desc: "ร้อยละภาษีมูลค่าเพิ่มมาตรฐาน (ค่าปกติคือ 7%)",
            type: "number",
            min: 0,
            max: 20,
            step: 1,
            defaultValue: 7
        },
        {
            key: "service_charge",
            category: "tax",
            categoryName: "📊 ภาษี/ค่าบริการ",
            label: "ค่าบริการ Service Charge (%)",
            desc: "บวกเปอร์เซ็นต์ค่าบริการเพิ่มท้ายบิล (0 คือไม่คิด)",
            type: "number",
            min: 0,
            max: 20,
            step: 1,
            defaultValue: 0
        }
    ];

    // -------------------------------------------------------------------------
    // 2. BUILT-IN PRESETS
    // -------------------------------------------------------------------------
    const BUILTIN_PRESETS = {
        cafe_default: {
            id: "cafe_default",
            name: "☕ Smart Café (Indigo Classic)",
            isBuiltin: true,
            config: {
                shop_name: "Smart Café & Roastery",
                shop_branch: "สาขา สุขุมวิท ซอย 21",
                shop_phone: "02-123-4567",
                shop_tax_id: "0105562012345",
                theme_mode: "light",
                theme_primary: "#4f46e5",
                theme_radius: "12px",
                receipt_paper_width: "80mm",
                receipt_footer_msg: "ขอบคุณที่มาอุดหนุน โอกาสหน้าเชิญใหม่นะคะ ✨",
                receipt_show_qr: true,
                receipt_show_tax: true,
                promptpay_id: "0812345678",
                promptpay_name: "Smart Café & Roastery",
                vat_enabled: true,
                vat_rate: 7,
                service_charge: 0
            }
        },
        earth_minimal: {
            id: "earth_minimal",
            name: "🍃 มินิมอล เอิร์ธโทน (Minimal Earth)",
            isBuiltin: true,
            config: {
                shop_name: "Matcha & Slow Bar",
                shop_branch: "สาขา นิมมานเหมินท์",
                shop_phone: "053-999-888",
                shop_tax_id: "0505562098765",
                theme_mode: "light",
                theme_primary: "#059669",
                theme_radius: "18px",
                receipt_paper_width: "80mm",
                receipt_footer_msg: "Green Tea & Peace of Mind 🍵 Have a nice day!",
                receipt_show_qr: true,
                receipt_show_tax: false,
                promptpay_id: "0891234567",
                promptpay_name: "Matcha & Slow Bar Co.",
                vat_enabled: false,
                vat_rate: 0,
                service_charge: 0
            }
        },
        night_bar: {
            id: "night_bar",
            name: "🍸 ไนท์คลับ & บาร์ (Midnight Dark)",
            isBuiltin: true,
            config: {
                shop_name: "Neon Moon Lounge & Bar",
                shop_branch: "สาขา ทองหล่อ",
                shop_phone: "02-777-6655",
                shop_tax_id: "0105563044123",
                theme_mode: "dark",
                theme_primary: "#8b5cf6",
                theme_radius: "12px",
                receipt_paper_width: "80mm",
                receipt_footer_msg: "Cheers! Thank you for spending the night with us 🥂",
                receipt_show_qr: true,
                receipt_show_tax: true,
                promptpay_id: "0845556677",
                promptpay_name: "Neon Moon Co., Ltd.",
                vat_enabled: true,
                vat_rate: 7,
                service_charge: 10
            }
        },
        hot_sale: {
            id: "hot_sale",
            name: "🔥 เทศกาลโปรโมชั่น (Festival Orange)",
            isBuiltin: true,
            config: {
                shop_name: "Smart Super Sale",
                shop_branch: "สาขา พิเศษ Mega Event",
                shop_phone: "02-111-2233",
                shop_tax_id: "0105562012345",
                theme_mode: "light",
                theme_primary: "#ea580c",
                theme_radius: "8px",
                receipt_paper_width: "80mm",
                receipt_footer_msg: "🎉 โปรโมชั่นเด็ดลดกระหน่ำ ขอบคุณที่มาอุดหนุน!",
                receipt_show_qr: true,
                receipt_show_tax: true,
                promptpay_id: "0812345678",
                promptpay_name: "Smart Super Sale Event",
                vat_enabled: true,
                vat_rate: 7,
                service_charge: 0
            }
        },
        fast_retail: {
            id: "fast_retail",
            name: "🏪 มินิมาร์ท รีเทล (Fast Retail 58mm)",
            isBuiltin: true,
            config: {
                shop_name: "Quick Express Mart",
                shop_branch: "สาขา 004 หน้าสถานี",
                shop_phone: "02-555-4321",
                shop_tax_id: "0105561088776",
                theme_mode: "light",
                theme_primary: "#0284c7",
                theme_radius: "6px",
                receipt_paper_width: "58mm",
                receipt_footer_msg: "ขอบคุณที่ใช้บริการ Quick Mart สะดวกรวดเร็วทุกวัน",
                receipt_show_qr: false,
                receipt_show_tax: true,
                promptpay_id: "0823334444",
                promptpay_name: "Quick Express Mart",
                vat_enabled: true,
                vat_rate: 7,
                service_charge: 0
            }
        }
    };

    // -------------------------------------------------------------------------
    // 3. STORAGE & STATE MANAGEMENT
    // -------------------------------------------------------------------------
    const STORAGE_PRESETS_KEY = "SMART_POS_STUDIO_PRESETS";
    const STORAGE_ACTIVE_CONFIG_KEY = "SMART_POS_STUDIO_ACTIVE_CONFIG";
    const STORAGE_APP_KEY = "SMART_POS_APP_V1";

    let presets = {};
    let currentPresetId = "cafe_default";
    let draftConfig = {};
    let isModified = false;
    let activeFilter = "all";
    let searchKeyword = "";

    // DOM Elements
    let tableBody = null;
    let presetSelect = null;
    let dirtyBadge = null;
    let previewIframe = null;
    let deviceFrame = null;
    let previewCanvasWrapper = null;
    let scaledViewportContainer = null;

    // Virtual Display Dimensions & Zoom State
    const VIRTUAL_DIMENSIONS = {
        desktop: { width: 1440, height: 900 },
        tablet: { width: 1024, height: 768 },
        receipt: { width: 420, height: 850 }
    };
    let currentZoomMode = "fit"; // 'fit' | number (e.g. 0.5)
    let currentScaleFactor = 0.5;

    // -------------------------------------------------------------------------
    // 4. INITIALIZATION
    // -------------------------------------------------------------------------
    function init() {
        loadPresetsFromStorage();

        // Check if there is an active deployed config
        const deployedRaw = localStorage.getItem(STORAGE_ACTIVE_CONFIG_KEY);
        if (deployedRaw) {
            try {
                const deployed = JSON.parse(deployedRaw);
                // If deployed exists, update default preset or match it
                if (deployed._presetId && presets[deployed._presetId]) {
                    currentPresetId = deployed._presetId;
                }
            } catch (e) {}
        }

        // Initialize draft from current preset
        loadPresetIntoDraft(currentPresetId);

        // Bind DOM Elements
        tableBody = document.getElementById("config-table-body");
        presetSelect = document.getElementById("preset-select");
        dirtyBadge = document.getElementById("dirty-badge");
        previewIframe = document.getElementById("preview-iframe");
        deviceFrame = document.getElementById("device-frame");
        previewCanvasWrapper = document.getElementById("preview-canvas-wrapper");
        scaledViewportContainer = document.getElementById("scaled-viewport-container");

        renderPresetDropdown();
        renderTable();
        bindGlobalEvents();
        updatePreviewScale();

        // Listen for iframe ready message
        window.addEventListener("message", handleIframeMessages);
        
        // Wait for iframe load to send initial config
        if (previewIframe) {
            previewIframe.addEventListener("load", () => {
                sendConfigToIframe(draftConfig, "preview");
            });
        }
    }

    function loadPresetsFromStorage() {
        presets = JSON.parse(JSON.stringify(BUILTIN_PRESETS));
        try {
            const saved = localStorage.getItem(STORAGE_PRESETS_KEY);
            if (saved) {
                const customPresets = JSON.parse(saved);
                Object.assign(presets, customPresets);
            }
        } catch (e) {
            console.error("[Studio] Failed to load presets", e);
        }
    }

    function savePresetsToStorage() {
        try {
            const customPresets = {};
            for (const [id, preset] of Object.entries(presets)) {
                if (!preset.isBuiltin) {
                    customPresets[id] = preset;
                }
            }
            localStorage.setItem(STORAGE_PRESETS_KEY, JSON.stringify(customPresets));
        } catch (e) {
            console.error("[Studio] Failed to persist presets", e);
        }
    }

    function loadPresetIntoDraft(presetId) {
        const preset = presets[presetId] || presets["cafe_default"];
        currentPresetId = preset.id;
        draftConfig = JSON.parse(JSON.stringify(preset.config));
        isModified = false;
        updateDirtyBadge();
    }

    // -------------------------------------------------------------------------
    // 5. TABLE RENDERING & FILTERING
    // -------------------------------------------------------------------------
    function renderTable() {
        if (!tableBody) return;
        tableBody.innerHTML = "";

        const filteredDefs = SETTING_DEFINITIONS.filter(def => {
            // Category filter
            if (activeFilter !== "all" && def.category !== activeFilter) {
                return false;
            }
            // Search keyword
            if (searchKeyword) {
                const kw = searchKeyword.toLowerCase();
                const matchLabel = def.label.toLowerCase().includes(kw);
                const matchDesc = def.desc.toLowerCase().includes(kw);
                const matchKey = def.key.toLowerCase().includes(kw);
                const matchCat = def.categoryName.toLowerCase().includes(kw);
                if (!matchLabel && !matchDesc && !matchKey && !matchCat) return false;
            }
            return true;
        });

        if (filteredDefs.length === 0) {
            const emptyTr = document.createElement("tr");
            emptyTr.innerHTML = `
                <td colspan="5" style="text-align: center; padding: 2.5rem; color: var(--studio-text-muted);">
                    <i data-lucide="search-x" style="width: 32px; height: 32px; margin-bottom: 0.5rem; opacity: 0.5;"></i>
                    <p>ไม่พบรายการตั้งค่าที่ตรงกับคำค้นหา "${escapeHtml(searchKeyword)}"</p>
                </td>
            `;
            tableBody.appendChild(emptyTr);
            if (window.lucide) lucide.createIcons();
            return;
        }

        const baseConfig = presets[currentPresetId]?.config || {};

        filteredDefs.forEach(def => {
            const val = draftConfig[def.key] !== undefined ? draftConfig[def.key] : def.defaultValue;
            const isRowModified = draftConfig[def.key] !== baseConfig[def.key];

            const tr = document.createElement("tr");
            if (isRowModified) tr.classList.add("row-modified");

            // Category TD
            const tdCat = document.createElement("td");
            tdCat.className = "col-cat";
            tdCat.innerHTML = `<span class="cat-badge">${escapeHtml(def.categoryName)}</span>`;

            // Item TD
            const tdItem = document.createElement("td");
            tdItem.className = "col-item";
            tdItem.innerHTML = `
                <div class="item-title">${escapeHtml(def.label)}</div>
                <div class="item-desc">${escapeHtml(def.desc)}</div>
            `;

            // Control TD
            const tdControl = document.createElement("td");
            tdControl.className = "col-control";
            tdControl.appendChild(renderInteractiveControl(def, val));

            // Key TD
            const tdKey = document.createElement("td");
            tdKey.className = "col-key";
            tdKey.textContent = def.key;

            // Status TD
            const tdStatus = document.createElement("td");
            tdStatus.className = "col-status";
            tdStatus.innerHTML = isRowModified 
                ? `<span style="color: #fbbf24; font-size: 0.72rem; font-weight: 600;">● แก้ไขแล้ว</span>` 
                : `<span style="color: #64748b; font-size: 0.72rem;">ปกติ</span>`;

            tr.appendChild(tdCat);
            tr.appendChild(tdItem);
            tr.appendChild(tdControl);
            tr.appendChild(tdKey);
            tr.appendChild(tdStatus);

            tableBody.appendChild(tr);
        });

        if (window.lucide) lucide.createIcons();
    }

    function renderInteractiveControl(def, val) {
        const wrapper = document.createElement("div");

        switch (def.type) {
            case "text": {
                const input = document.createElement("input");
                input.type = "text";
                input.className = "ctrl-input";
                input.value = val || "";
                input.addEventListener("input", (e) => {
                    handleValueChange(def.key, e.target.value);
                });
                wrapper.appendChild(input);
                break;
            }

            case "color": {
                const colWrap = document.createElement("div");
                colWrap.className = "color-control-wrapper";

                const swatch = document.createElement("input");
                swatch.type = "color";
                swatch.className = "color-swatch-input";
                swatch.value = val || "#4f46e5";

                const textInput = document.createElement("input");
                textInput.type = "text";
                textInput.className = "color-text-input";
                textInput.value = (val || "#4f46e5").toUpperCase();

                swatch.addEventListener("input", (e) => {
                    textInput.value = e.target.value.toUpperCase();
                    handleValueChange(def.key, e.target.value);
                });

                textInput.addEventListener("input", (e) => {
                    let v = e.target.value;
                    if (!v.startsWith("#")) v = "#" + v;
                    if (/^#[0-9A-Fa-f]{6}$/.test(v)) {
                        swatch.value = v;
                        handleValueChange(def.key, v);
                    }
                });

                colWrap.appendChild(swatch);
                colWrap.appendChild(textInput);
                wrapper.appendChild(colWrap);
                break;
            }

            case "select": {
                const select = document.createElement("select");
                select.className = "ctrl-select";
                def.options.forEach(opt => {
                    const optionEl = document.createElement("option");
                    optionEl.value = opt.value;
                    optionEl.textContent = opt.label;
                    if (opt.value === val) optionEl.selected = true;
                    select.appendChild(optionEl);
                });
                select.addEventListener("change", (e) => {
                    handleValueChange(def.key, e.target.value);
                });
                wrapper.appendChild(select);
                break;
            }

            case "switch": {
                const label = document.createElement("label");
                label.className = "switch-control";

                const checkbox = document.createElement("input");
                checkbox.type = "checkbox";
                checkbox.checked = Boolean(val);
                checkbox.addEventListener("change", (e) => {
                    handleValueChange(def.key, e.target.checked);
                });

                const slider = document.createElement("span");
                slider.className = "switch-slider";

                label.appendChild(checkbox);
                label.appendChild(slider);
                wrapper.appendChild(label);
                break;
            }

            case "number": {
                const stepWrap = document.createElement("div");
                stepWrap.className = "stepper-control";

                const minusBtn = document.createElement("button");
                minusBtn.type = "button";
                minusBtn.className = "stepper-btn";
                minusBtn.textContent = "-";

                const numInput = document.createElement("input");
                numInput.type = "number";
                numInput.className = "stepper-input";
                numInput.value = val !== undefined ? val : def.defaultValue;
                if (def.min !== undefined) numInput.min = def.min;
                if (def.max !== undefined) numInput.max = def.max;
                if (def.step !== undefined) numInput.step = def.step;

                const plusBtn = document.createElement("button");
                plusBtn.type = "button";
                plusBtn.className = "stepper-btn";
                plusBtn.textContent = "+";

                minusBtn.addEventListener("click", () => {
                    let cur = Number(numInput.value) || 0;
                    const step = def.step || 1;
                    const min = def.min !== undefined ? def.min : -Infinity;
                    if (cur - step >= min) {
                        cur -= step;
                        numInput.value = cur;
                        handleValueChange(def.key, cur);
                    }
                });

                plusBtn.addEventListener("click", () => {
                    let cur = Number(numInput.value) || 0;
                    const step = def.step || 1;
                    const max = def.max !== undefined ? def.max : Infinity;
                    if (cur + step <= max) {
                        cur += step;
                        numInput.value = cur;
                        handleValueChange(def.key, cur);
                    }
                });

                numInput.addEventListener("input", (e) => {
                    handleValueChange(def.key, Number(e.target.value));
                });

                stepWrap.appendChild(minusBtn);
                stepWrap.appendChild(numInput);
                stepWrap.appendChild(plusBtn);
                wrapper.appendChild(stepWrap);
                break;
            }
        }

        return wrapper;
    }

    // -------------------------------------------------------------------------
    // 6. REAL-TIME VALUE CHANGES & PREVIEW SYNC
    // -------------------------------------------------------------------------
    function handleValueChange(key, value) {
        draftConfig[key] = value;
        isModified = true;
        updateDirtyBadge();

        // Send to Live Iframe via postMessage immediately
        sendConfigToIframe(draftConfig, "preview");

        // Subtle update to modified table status row without re-rendering entire table
        highlightRowStatus(key);
    }

    function highlightRowStatus(key) {
        const baseConfig = presets[currentPresetId]?.config || {};
        const isDiff = draftConfig[key] !== baseConfig[key];
        
        // Find row by key cell text
        const rows = tableBody.querySelectorAll("tr");
        rows.forEach(tr => {
            const keyTd = tr.querySelector(".col-key");
            if (keyTd && keyTd.textContent === key) {
                if (isDiff) {
                    tr.classList.add("row-modified");
                    const stTd = tr.querySelector(".col-status");
                    if (stTd) stTd.innerHTML = `<span style="color: #fbbf24; font-size: 0.72rem; font-weight: 600;">● แก้ไขแล้ว</span>`;
                } else {
                    tr.classList.remove("row-modified");
                    const stTd = tr.querySelector(".col-status");
                    if (stTd) stTd.innerHTML = `<span style="color: #64748b; font-size: 0.72rem;">ปกติ</span>`;
                }
            }
        });
    }

    let currentViewport = "desktop";

    function sendConfigToIframe(config, mode = "preview") {
        if (!previewIframe || !previewIframe.contentWindow) return;
        
        previewIframe.contentWindow.postMessage({
            type: mode === "deploy" ? "POS_STUDIO_DEPLOY" : "POS_STUDIO_PREVIEW_UPDATE",
            config: config,
            showReceipt: currentViewport === "receipt"
        }, "*");
    }

    function handleIframeMessages(event) {
        const data = event.data;
        if (!data || typeof data !== "object") return;

        if (data.type === "POS_STUDIO_PONG") {
            // Handshake confirmed
            sendConfigToIframe(draftConfig, "preview");
        }
    }

    function updateDirtyBadge() {
        if (!dirtyBadge) return;
        if (isModified) {
            dirtyBadge.className = "badge-dirty";
            dirtyBadge.innerHTML = `<i data-lucide="alert-circle" style="width: 12px; height: 12px;"></i> มีการแก้ไข (Unsaved)`;
        } else {
            dirtyBadge.className = "badge-clean";
            dirtyBadge.innerHTML = `<i data-lucide="check-circle-2" style="width: 12px; height: 12px;"></i> บันทึกแล้ว (Synced)`;
        }
        if (window.lucide) lucide.createIcons();
    }

    // -------------------------------------------------------------------------
    // 7. PRESET MANAGEMENT (SAVE, LOAD, SWITCH, CREATE NEW, DELETE)
    // -------------------------------------------------------------------------
    function renderPresetDropdown() {
        if (!presetSelect) return;
        presetSelect.innerHTML = "";

        // Group by Builtin vs Custom
        const builtinOptgroup = document.createElement("optgroup");
        builtinOptgroup.label = "── พรีเซ็ตมาตรฐาน (Built-in) ──";

        const customOptgroup = document.createElement("optgroup");
        customOptgroup.label = "── พรีเซ็ตที่บันทึกไว้ (Custom) ──";

        let customCount = 0;

        for (const [id, preset] of Object.entries(presets)) {
            const opt = document.createElement("option");
            opt.value = id;
            opt.textContent = preset.name;
            if (id === currentPresetId) opt.selected = true;

            if (preset.isBuiltin) {
                builtinOptgroup.appendChild(opt);
            } else {
                customOptgroup.appendChild(opt);
                customCount++;
            }
        }

        presetSelect.appendChild(builtinOptgroup);
        if (customCount > 0) {
            presetSelect.appendChild(customOptgroup);
        }
    }

    function switchPreset(newPresetId) {
        if (isModified) {
            const confirmDiscard = confirm("มีการแก้ไขที่ยังไม่ได้บันทึก ต้องการสลับ Preset โดยไม่บันทึกหรือไม่?");
            if (!confirmDiscard) {
                presetSelect.value = currentPresetId;
                return;
            }
        }

        loadPresetIntoDraft(newPresetId);
        renderPresetDropdown();
        renderTable();
        sendConfigToIframe(draftConfig, "preview");
        showToast("สลับไปยัง Preset: " + presets[newPresetId].name, "info");
    }

    function saveCurrentPreset() {
        const preset = presets[currentPresetId];
        if (!preset) return;

        if (preset.isBuiltin) {
            // Cannot directly overwrite system preset -> prompt to save as new
            openSaveAsModal(preset.name + " (ฉบับแก้ไข)");
            return;
        }

        preset.config = JSON.parse(JSON.stringify(draftConfig));
        savePresetsToStorage();
        isModified = false;
        updateDirtyBadge();
        renderTable();
        showToast(`บันทึก Preset "${preset.name}" เรียบร้อยแล้ว`, "success");
    }

    function saveAsNewPreset(newName) {
        if (!newName || !newName.trim()) {
            alert("กรุณาระบุชื่อ Preset");
            return;
        }

        const newId = "preset_custom_" + Date.now();
        presets[newId] = {
            id: newId,
            name: newName.trim(),
            isBuiltin: false,
            config: JSON.parse(JSON.stringify(draftConfig))
        };

        currentPresetId = newId;
        savePresetsToStorage();
        isModified = false;
        updateDirtyBadge();
        renderPresetDropdown();
        renderTable();
        showToast(`สร้าง Preset ใหม่ "${newName}" สำเร็จ`, "success");
    }

    function deleteCurrentPreset() {
        const preset = presets[currentPresetId];
        if (!preset) return;

        if (preset.isBuiltin) {
            alert("ไม่สามารถลบ Preset มาตรฐานของระบบได้");
            return;
        }

        const ok = confirm(`ต้องการลบ Preset "${preset.name}" ใช่หรือไม่?`);
        if (!ok) return;

        delete presets[currentPresetId];
        savePresetsToStorage();
        currentPresetId = "cafe_default";
        loadPresetIntoDraft(currentPresetId);
        renderPresetDropdown();
        renderTable();
        sendConfigToIframe(draftConfig, "preview");
        showToast("ลบ Preset สำเร็จ", "warning");
    }

    function resetDraft() {
        loadPresetIntoDraft(currentPresetId);
        renderTable();
        sendConfigToIframe(draftConfig, "preview");
        showToast("รีเซ็ตค่ากลับเป็นค่าดั้งเดิมของ Preset แล้ว", "info");
    }

    // -------------------------------------------------------------------------
    // 8. DEPLOYMENT PIPELINE (PUBLISH TO LIVE POS)
    // -------------------------------------------------------------------------
    function deployToPOS() {
        try {
            // 1. Save to studio active config
            const deployedPayload = {
                ...draftConfig,
                _deployedAt: new Date().toISOString(),
                _presetId: currentPresetId,
                _presetName: presets[currentPresetId]?.name || "Custom"
            };
            localStorage.setItem(STORAGE_ACTIVE_CONFIG_KEY, JSON.stringify(deployedPayload));

            // 2. Persist directly into main POS store storage (SMART_POS_APP_V1)
            let appData = {};
            try {
                const raw = localStorage.getItem(STORAGE_APP_KEY);
                if (raw) appData = JSON.parse(raw);
            } catch (e) {}

            if (!appData.shopInfo) appData.shopInfo = {};

            // Map Studio Config to POS Store schema
            appData.shopInfo.name = draftConfig.shop_name;
            appData.shopInfo.branch = draftConfig.shop_branch;
            appData.shopInfo.phone = draftConfig.shop_phone;
            appData.shopInfo.taxId = draftConfig.shop_tax_id;
            appData.shopInfo.promptPay = draftConfig.promptpay_id;
            appData.shopInfo.promptPayName = draftConfig.promptpay_name;
            appData.shopInfo.receiptFooter = draftConfig.receipt_footer_msg;
            appData.shopInfo.paperWidth = draftConfig.receipt_paper_width;
            appData.shopInfo.vatEnabled = Boolean(draftConfig.vat_enabled);
            appData.shopInfo.vatRate = Number(draftConfig.vat_rate);
            appData.shopInfo.primaryColor = draftConfig.theme_primary;
            appData.theme = draftConfig.theme_mode;

            localStorage.setItem(STORAGE_APP_KEY, JSON.stringify(appData));

            // 3. Send Deploy command to Iframe
            sendConfigToIframe(draftConfig, "deploy");

            // 4. Update status & show toast
            isModified = false;
            updateDirtyBadge();
            renderTable();

            showToast("🚀 Deploy สำเร็จ! หน้าร้าน POS อัปเดตการตั้งค่าเรียบร้อยแล้ว", "success");
        } catch (e) {
            console.error("[Studio] Deploy error", e);
            alert("เกิดข้อผิดพลาดในการ Deploy: " + e.message);
        }
    }

    // -------------------------------------------------------------------------
    // 9. VIEWPORT & NAVIGATION CONTROLS (SCALED VIRTUAL SCREEN)
    // -------------------------------------------------------------------------
    function updatePreviewScale() {
        if (!deviceFrame || !previewCanvasWrapper || !scaledViewportContainer) return;

        const dim = VIRTUAL_DIMENSIONS[currentViewport] || VIRTUAL_DIMENSIONS.desktop;
        const availableW = previewCanvasWrapper.clientWidth - 40;
        const availableH = previewCanvasWrapper.clientHeight - 40;

        if (availableW <= 0 || availableH <= 0) return;

        let scale = 1;
        if (currentZoomMode === "fit") {
            const scaleX = availableW / dim.width;
            const scaleY = availableH / dim.height;
            scale = Math.min(scaleX, scaleY);
            // Cap to reasonable limits
            scale = Math.max(0.15, Math.min(1.0, scale));
        } else {
            scale = Number(currentZoomMode);
        }

        currentScaleFactor = scale;

        // Apply real resolution to frame and scale it down
        deviceFrame.style.width = dim.width + "px";
        deviceFrame.style.height = dim.height + "px";
        deviceFrame.style.transform = `scale(${scale})`;

        // Scale bounding container so flexbox centers it nicely
        scaledViewportContainer.style.width = Math.round(dim.width * scale) + "px";
        scaledViewportContainer.style.height = Math.round(dim.height * scale) + "px";

        // Update Zoom Label
        const zoomLabel = document.getElementById("zoom-level-label");
        if (zoomLabel) {
            zoomLabel.textContent = Math.round(scale * 100) + "%";
        }

        const fitBtn = document.getElementById("btn-zoom-fit");
        if (fitBtn) {
            fitBtn.classList.toggle("active", currentZoomMode === "fit");
        }
    }

    function setViewport(mode) {
        if (!deviceFrame) return;
        currentViewport = mode;
        deviceFrame.className = "device-frame " + mode;

        document.querySelectorAll(".viewport-btn").forEach(btn => {
            btn.classList.toggle("active", btn.dataset.viewport === mode);
        });

        updatePreviewScale();

        if (previewIframe && previewIframe.contentWindow) {
            previewIframe.contentWindow.postMessage({
                type: "POS_STUDIO_VIEWPORT",
                viewport: mode,
                config: draftConfig
            }, "*");
        }
    }

    // -------------------------------------------------------------------------
    // 10. MODAL & TOAST UTILITIES
    // -------------------------------------------------------------------------
    function openSaveAsModal(suggestedName = "") {
        const modal = document.getElementById("modal-save-preset");
        const nameInput = document.getElementById("input-new-preset-name");
        if (!modal || !nameInput) return;

        nameInput.value = suggestedName || `Preset ของฉัน (${new Date().toLocaleDateString("th-TH")})`;
        modal.classList.add("active");
        setTimeout(() => nameInput.focus(), 100);
    }

    function closeSaveAsModal() {
        const modal = document.getElementById("modal-save-preset");
        if (modal) modal.classList.remove("active");
    }

    function showToast(message, type = "info") {
        const container = document.getElementById("studio-toast-container");
        if (!container) return;

        const toast = document.createElement("div");
        toast.className = `studio-toast ${type}`;
        
        let iconName = "info";
        if (type === "success") iconName = "check-circle";
        if (type === "warning") iconName = "alert-triangle";

        toast.innerHTML = `
            <i data-lucide="${iconName}" style="width: 16px; height: 16px;"></i>
            <span>${escapeHtml(message)}</span>
        `;

        container.appendChild(toast);
        if (window.lucide) lucide.createIcons();

        setTimeout(() => {
            toast.style.opacity = "0";
            toast.style.transform = "translateY(10px)";
            toast.style.transition = "all 0.25s ease";
            setTimeout(() => toast.remove(), 250);
        }, 3200);
    }

    function escapeHtml(text) {
        if (text === null || text === undefined) return "";
        return String(text)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    // -------------------------------------------------------------------------
    // 11. GLOBAL EVENT BINDINGS
    // -------------------------------------------------------------------------
    function bindGlobalEvents() {
        // Preset Dropdown change
        presetSelect?.addEventListener("change", (e) => {
            switchPreset(e.target.value);
        });

        // Navbar Action Buttons
        document.getElementById("btn-save-preset")?.addEventListener("click", saveCurrentPreset);
        document.getElementById("btn-save-as-preset")?.addEventListener("click", () => openSaveAsModal());
        document.getElementById("btn-delete-preset")?.addEventListener("click", deleteCurrentPreset);
        document.getElementById("btn-reset-draft")?.addEventListener("click", resetDraft);
        document.getElementById("btn-deploy-pos")?.addEventListener("click", deployToPOS);

        // Search Input
        const searchInput = document.getElementById("table-search-input");
        searchInput?.addEventListener("input", (e) => {
            searchKeyword = e.target.value.trim();
            renderTable();
        });

        // Category Filter Chips
        document.querySelectorAll(".chip-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                document.querySelectorAll(".chip-btn").forEach(b => b.classList.remove("active"));
                btn.classList.add("active");
                activeFilter = btn.dataset.filter || "all";
                renderTable();
            });
        });

        // Zoom Controls
        document.getElementById("btn-zoom-fit")?.addEventListener("click", () => {
            currentZoomMode = "fit";
            updatePreviewScale();
        });

        document.getElementById("btn-zoom-in")?.addEventListener("click", () => {
            currentZoomMode = Math.min(1.2, currentScaleFactor + 0.08);
            updatePreviewScale();
        });

        document.getElementById("btn-zoom-out")?.addEventListener("click", () => {
            currentZoomMode = Math.max(0.2, currentScaleFactor - 0.08);
            updatePreviewScale();
        });

        // POS View Switching Tabs (Cashier vs Settings)
        document.querySelectorAll(".pos-view-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                document.querySelectorAll(".pos-view-btn").forEach(b => b.classList.remove("active"));
                btn.classList.add("active");
                const targetView = btn.dataset.posView;
                if (previewIframe && previewIframe.contentWindow) {
                    previewIframe.contentWindow.postMessage({
                        type: "POS_STUDIO_NAVIGATE",
                        viewId: targetView
                    }, "*");
                }
            });
        });

        // Automatic Scaling on Resize
        window.addEventListener("resize", () => {
            if (currentZoomMode === "fit") updatePreviewScale();
        });

        if (window.ResizeObserver && previewCanvasWrapper) {
            const ro = new ResizeObserver(() => {
                if (currentZoomMode === "fit") updatePreviewScale();
            });
            ro.observe(previewCanvasWrapper);
        }

        // Viewport Switchers
        document.querySelectorAll(".viewport-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                setViewport(btn.dataset.viewport);
            });
        });

        // Iframe Tools (Reload, Open in New Tab)
        document.getElementById("btn-reload-preview")?.addEventListener("click", () => {
            if (previewIframe) {
                previewIframe.src = previewIframe.src;
            }
        });

        document.getElementById("btn-open-preview-tab")?.addEventListener("click", () => {
            window.open("index.html", "_blank");
        });

        // Save As Modal buttons
        document.getElementById("btn-modal-cancel")?.addEventListener("click", closeSaveAsModal);
        document.getElementById("btn-modal-confirm")?.addEventListener("click", () => {
            const nameInput = document.getElementById("input-new-preset-name");
            if (nameInput) {
                saveAsNewPreset(nameInput.value);
                closeSaveAsModal();
            }
        });

        // Keyboard Shortcut: Ctrl+S to Deploy
        window.addEventListener("keydown", (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                e.preventDefault();
                deployToPOS();
            }
        });
    }

    // Run on DOM ready
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
