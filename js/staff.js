/* ==========================================================================
   SMART POS - STAFF DIRECTORY, PAYROLL & LEAVE MANAGEMENT MODULE (js/staff.js)
   ========================================================================== */

class StaffManager {
    constructor() {
        this.store = window.posStore;
        this.selectedStaffForPayout = null;
        this.selectedStaffForResign = null;
        this.currentPositionFilter = 'all';
        this.currentSearchKeyword = '';
        this.historyMonthFilter = 'all';
        this.historyPeriodFilter = 'all';
        this.historyStaffFilter = 'all';
    }

    init() {
        this.bindEvents();
    }

    bindEvents() {
        // Add Staff Button
        const btnAddStaff = document.getElementById("btn-add-staff-modal");
        if (btnAddStaff) {
            btnAddStaff.addEventListener("click", () => {
                this.openStaffFormModal(null);
            });
        }

        // Open Leave Rules Policy Modal
        const btnOpenLeaveRules = document.getElementById("btn-open-leave-rules-modal");
        if (btnOpenLeaveRules) {
            btnOpenLeaveRules.addEventListener("click", () => {
                this.openLeaveRulesModal();
            });
        }

        // Toggle Leave Quota & Display Settings Panel
        const btnToggleLeaveSettings = document.getElementById("btn-toggle-staff-leave-settings");
        if (btnToggleLeaveSettings) {
            btnToggleLeaveSettings.addEventListener("click", () => {
                const panel = document.getElementById("staff-leave-settings-panel");
                if (!panel) return;
                const willOpen = panel.classList.contains("hidden");
                if (willOpen) {
                    this.renderLeaveSettingsPanel();
                    panel.classList.remove("hidden");
                } else {
                    panel.classList.add("hidden");
                }
            });
        }

        // Staff Form Submit
        const staffForm = document.getElementById("form-staff-detail");
        if (staffForm) {
            staffForm.addEventListener("submit", (e) => {
                e.preventDefault();
                this.saveStaffFromForm();
            });
        }

        // Position change inside modal to toggle Part-Time vs Full-Time fields
        const posSelect = document.getElementById("staff-form-position");
        if (posSelect) {
            posSelect.addEventListener("change", () => {
                this.togglePositionFields(posSelect.value);
            });
        }

        // Bank Select change to toggle custom bank name input
        const bankSelect = document.getElementById("staff-form-bank-name");
        const bankOtherGroup = document.getElementById("group-staff-bank-other");
        const bankOtherInput = document.getElementById("staff-form-bank-other");
        if (bankSelect && bankOtherGroup) {
            bankSelect.addEventListener("change", () => {
                if (bankSelect.value === "OTHER") {
                    bankOtherGroup.classList.remove("hidden");
                    if (bankOtherInput) bankOtherInput.focus();
                } else {
                    bankOtherGroup.classList.add("hidden");
                }
            });
        }

        // Staff Search Input
        const searchInput = document.getElementById("staff-search-input");
        if (searchInput) {
            searchInput.addEventListener("input", (e) => {
                this.currentSearchKeyword = (e.target.value || "").trim().toLowerCase();
                this.renderStaffList();
            });
        }

        // Staff Position Filter Buttons (All, Full-time, Part-time, Resigned)
        const filterGroup = document.getElementById("staff-filter-position-group");
        if (filterGroup) {
            filterGroup.querySelectorAll("button").forEach(btn => {
                btn.addEventListener("click", () => {
                    filterGroup.querySelectorAll("button").forEach(b => {
                        b.classList.remove("active", "btn-primary");
                        b.classList.add("btn-secondary");
                    });
                    btn.classList.add("active", "btn-primary");
                    btn.classList.remove("btn-secondary");
                    this.currentPositionFilter = btn.getAttribute("data-pos") || "all";
                    this.renderStaffList();
                });
            });
        }

        // Shortcut Button: Jump to Roster / Payroll Cutoff Panel
        const btnGotoRoster = document.getElementById("btn-goto-roster-payroll");
        if (btnGotoRoster) {
            btnGotoRoster.addEventListener("click", () => {
                const rosterTabBtn = document.querySelector('.settings-nav-btn[data-settings-tab="panel-roster"]');
                if (rosterTabBtn) {
                    rosterTabBtn.click();
                }
            });
        }

        // Payroll History Filter: Month
        const histMonthFilter = document.getElementById("payroll-history-month-filter");
        if (histMonthFilter) {
            histMonthFilter.addEventListener("change", (e) => {
                this.historyMonthFilter = e.target.value;
                this.renderPayrollHistoryTable();
            });
        }

        // Payroll History Filter: Period
        const histPeriodFilter = document.getElementById("payroll-history-period-filter");
        if (histPeriodFilter) {
            histPeriodFilter.addEventListener("change", (e) => {
                this.historyPeriodFilter = e.target.value;
                this.renderPayrollHistoryTable();
            });
        }

        // Payroll History Filter: Staff
        const histStaffFilter = document.getElementById("payroll-history-staff-filter");
        if (histStaffFilter) {
            histStaffFilter.addEventListener("change", (e) => {
                this.historyStaffFilter = e.target.value;
                this.renderPayrollHistoryTable();
            });
        }

        // Legacy Selectors (Keep for backward compatibility if present)
        const payPeriodSelect = document.getElementById("payroll-period-select");
        if (payPeriodSelect) {
            payPeriodSelect.addEventListener("change", () => {
                this.renderPayrollTable();
            });
        }

        const payMonthSelect = document.getElementById("payroll-month-select");
        if (payMonthSelect) {
            payMonthSelect.addEventListener("change", () => {
                this.renderPayrollTable();
            });
        }
    }

    render() {
        this.renderStaffList();
        this.renderPayrollHistory();
    }

    // ----------------------------------------------------------------------
    // STAFF LIST RENDERING
    // ----------------------------------------------------------------------
    // =========================================================================
    // ANNIVERSARY-YEAR LEAVE QUOTA, USAGE CALCULATION & SETTINGS (EXCL. DAY OFF)
    // =========================================================================
    getLeaveTypeDefinitions() {
        const symbols = (this.store && this.store.rosterSymbols && Object.keys(this.store.rosterSymbols).length > 0)
            ? this.store.rosterSymbols
            : (this.store && this.store.getDefaultRosterSymbols ? this.store.getDefaultRosterSymbols() : {});

        const baseOrder = ["PH", "V", "CO", "S", "wo"];
        const found = new Map();

        // Seed standard leave types (excluding Day Off)
        const defaultsMeta = {
            PH: { key: "PH", code: "PH", name: "วันหยุดตามประเพณี", bg: "#dc2626", color: "#ffffff" },
            V:  { key: "V",  code: "V",  name: "วันลาพักร้อน",     bg: "#dcfce7", color: "#166534" },
            CO: { key: "CO", code: "CO", name: "ลากิจ",            bg: "#cffafe", color: "#155e75" },
            S:  { key: "S",  code: "S",  name: "วันลาป่วย",        bg: "#f3e8ff", color: "#6b21a8" },
            wo: { key: "wo", code: "w/o", name: "ลาไม่รับค่าจ้าง",  bg: "#f1f5f9", color: "#475569" }
        };
        baseOrder.forEach(k => found.set(k, { ...defaultsMeta[k] }));

        Object.values(symbols).forEach(sym => {
            if (!sym || !sym.code) return;
            const rawCode = String(sym.code).trim();
            const lower = rawCode.toLowerCase();
            const upper = rawCode.toUpperCase();
            // Strictly exclude Day Off, Work shifts, and OT
            if (lower === "off" || upper === "CD" || sym.type === "off" || sym.type === "work" || sym.type === "ot") return;
            if (sym.type !== "leave" && sym.type !== "unpaid") return;

            let key = sym.leaveType || rawCode;
            if (lower === "w/o" || upper.startsWith("W/O") || key === "wo") key = "wo";
            else if (upper === "PH") key = "PH";
            else if (upper === "V") key = "V";
            else if (upper === "CO") key = "CO";
            else if (upper === "S") key = "S";

            found.set(key, {
                key,
                code: rawCode,
                name: sym.name || rawCode,
                bg: sym.bg || "#e2e8f0",
                color: sym.color || "#0f172a"
            });
        });

        return Array.from(found.values());
    }

    _formatThaiDateShort(isoStr) {
        if (!isoStr || isoStr.length < 10) return "-";
        const y = parseInt(isoStr.substring(0, 4), 10) + 543;
        return `${isoStr.substring(8, 10)}/${isoStr.substring(5, 7)}/${y}`;
    }

    _toLocalIsoDate(d) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }

    getStaffAnniversaryCycle(contractStartDate, refDate = new Date()) {
        const ref = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
        const refY = ref.getFullYear();

        if (!contractStartDate || !String(contractStartDate).trim()) {
            const start = new Date(refY, 0, 1);
            const end = new Date(refY, 11, 31);
            return {
                hasStartDate: false,
                startIso: "",
                cycleStartIso: this._toLocalIsoDate(start),
                cycleEndIso: this._toLocalIsoDate(end),
                cycleNumber: 1,
                label: `รอบปีปฏิทิน ${refY + 543} (ยังไม่ระบุวันเริ่มงาน)`
            };
        }

        const raw = String(contractStartDate).trim();
        let sy, sm, sd;
        if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
            sy = parseInt(raw.substring(0, 4), 10);
            sm = parseInt(raw.substring(5, 7), 10) - 1;
            sd = parseInt(raw.substring(8, 10), 10);
        } else {
            const parsed = new Date(raw);
            if (isNaN(parsed.getTime())) {
                return this.getStaffAnniversaryCycle("", refDate);
            }
            sy = parsed.getFullYear();
            sm = parsed.getMonth();
            sd = parsed.getDate();
        }
        if (sy > 2400) sy -= 543;

        const hireDate = new Date(sy, sm, sd);
        const startIso = this._toLocalIsoDate(hireDate);

        // Determine current 1-year cycle anchored on hire anniversary month/day
        let cycleStartYear = refY;
        let annivThisYear = new Date(refY, sm, sd);
        if (annivThisYear > ref) {
            cycleStartYear = refY - 1;
        }
        if (cycleStartYear < sy) {
            cycleStartYear = sy;
        }

        const cycleStart = new Date(cycleStartYear, sm, sd);
        const nextAnniv = new Date(cycleStartYear + 1, sm, sd);
        const cycleEnd = new Date(nextAnniv.getFullYear(), nextAnniv.getMonth(), nextAnniv.getDate() - 1);
        const cycleNumber = Math.max(1, (cycleStartYear - sy) + 1);

        const cycleStartIso = this._toLocalIsoDate(cycleStart);
        const cycleEndIso = this._toLocalIsoDate(cycleEnd);

        return {
            hasStartDate: true,
            startIso,
            cycleStartIso,
            cycleEndIso,
            cycleNumber,
            label: `รอบปีที่ ${cycleNumber} (${this._formatThaiDateShort(cycleStartIso)} – ${this._formatThaiDateShort(cycleEndIso)})`
        };
    }

    calculateStaffCycleLeaveUsage(staff, refDate = new Date()) {
        const cycle = this.getStaffAnniversaryCycle(staff ? staff.contractStartDate : "", refDate);
        const defs = this.getLeaveTypeDefinitions();
        const used = {};
        defs.forEach(d => { used[d.key] = 0; });
        let totalUsed = 0;

        if (!staff || !this.store || !this.store.rosterSchedules) {
            return { cycle, used, totalUsed };
        }

        const symbols = this.store.rosterSymbols || (this.store.getDefaultRosterSymbols ? this.store.getDefaultRosterSymbols() : {});
        const startMonth = cycle.cycleStartIso.substring(0, 7);
        const endMonth = cycle.cycleEndIso.substring(0, 7);

        Object.keys(this.store.rosterSchedules).forEach(monthKey => {
            if (!/^\d{4}-\d{2}$/.test(monthKey)) return;
            if (monthKey < startMonth || monthKey > endMonth) return;

            const roster = this.store.rosterSchedules[monthKey];
            const staffCells = roster && roster.cells ? roster.cells[staff.id] : null;
            if (!staffCells || typeof staffCells !== "object") return;

            Object.keys(staffCells).forEach(dayKey => {
                const dayNum = parseInt(dayKey, 10);
                if (isNaN(dayNum) || dayNum < 1 || dayNum > 31) return;
                const cellIso = `${monthKey}-${String(dayNum).padStart(2, "0")}`;
                if (cellIso < cycle.cycleStartIso || cellIso > cycle.cycleEndIso) return;

                const rawVal = String(staffCells[dayKey] || "").trim();
                if (!rawVal) return;

                const upperVal = rawVal.toUpperCase();
                const lowerVal = rawVal.toLowerCase();
                const symDef = symbols[rawVal] || symbols[upperVal] || symbols[lowerVal] ||
                    Object.values(symbols).find(s => (s.code || "").toLowerCase() === lowerVal);

                // Strictly exclude Day Off, Work shifts, and OT
                if (lowerVal === "off" || upperVal === "CD" || symDef?.type === "off" || symDef?.type === "work" || symDef?.type === "ot") {
                    return;
                }

                let matchedKey = null;
                if (upperVal === "PH" || symDef?.leaveType === "PH") matchedKey = "PH";
                else if (upperVal === "V" || symDef?.leaveType === "V") matchedKey = "V";
                else if (upperVal === "CO" || symDef?.leaveType === "CO") matchedKey = "CO";
                else if (upperVal === "S" || symDef?.leaveType === "S") matchedKey = "S";
                else if (lowerVal === "w/o" || upperVal.startsWith("W/O") || symDef?.type === "unpaid" || symDef?.leaveType === "wo") matchedKey = "wo";
                else if (symDef && symDef.type === "leave") matchedKey = symDef.leaveType || symDef.code;

                if (matchedKey) {
                    const rule = (this.store && this.store.getLeaveRuleForCode)
                        ? this.store.getLeaveRuleForCode(rawVal, symDef)
                        : null;
                    const cellDateObj = new Date(parseInt(monthKey.substring(0, 4), 10), parseInt(monthKey.substring(5, 7), 10) - 1, dayNum);
                    const dow = cellDateObj.getDay(); // 0=Sun, 6=Sat
                    const isWeekend = (dow === 0 || dow === 6);
                    const holidaysList = (this.store && Array.isArray(this.store.holidays)) ? this.store.holidays : [];
                    const isHoliday = holidaysList.some(h => h && (h.date === cellIso || h === cellIso));

                    let dayCost = 1;
                    if (rule) {
                        if (isHoliday && rule.holidayCost !== undefined) dayCost = Number(rule.holidayCost);
                        else if (isWeekend && rule.weekendCost !== undefined) dayCost = Number(rule.weekendCost);
                        else if (rule.weekdayCost !== undefined) dayCost = Number(rule.weekdayCost);
                        if (isNaN(dayCost) || dayCost < 0) dayCost = 1;
                    }
                    used[matchedKey] = Number(((used[matchedKey] || 0) + dayCost).toFixed(2));
                    totalUsed = Number((totalUsed + dayCost).toFixed(2));
                }
            });
        });

        return { cycle, used, totalUsed };
    }

    renderLeaveSettingsPanel() {
        const panel = document.getElementById("staff-leave-settings-panel");
        if (!panel || !this.store) return;

        const cfg = this.store.getStaffLeaveSettings ? this.store.getStaffLeaveSettings() : { quotas: {}, visibleTypes: {}, showCyclePeriod: true, showTotalUsed: true };
        const defs = this.getLeaveTypeDefinitions();

        const cardsHtml = defs.map(def => {
            const isChecked = cfg.visibleTypes[def.key] !== undefined ? Boolean(cfg.visibleTypes[def.key]) : true;
            const quotaVal = cfg.quotas[def.key] !== undefined ? Number(cfg.quotas[def.key]) : 0;
            return `
                <div class="staff-leave-setting-card">
                    <label>
                        <input type="checkbox" class="chk-staff-leave-visible" data-leave-key="${def.key}" ${isChecked ? "checked" : ""}>
                        <span class="chip-code" style="background:${def.bg}; color:${def.color}; padding:1px 6px; border-radius:4px; font-size:0.72rem; font-weight:800;">${def.code}</span>
                        <span>${def.name}</span>
                    </label>
                    <div style="display:flex; align-items:center; gap:4px;" title="โควต้าจำนวนวันต่อ 1 รอบปี (0 = นับวันที่ใช้แบบไม่จำกัด)">
                        <input type="number" min="0" max="365" step="1" class="staff-leave-quota-input" data-leave-key="${def.key}" value="${quotaVal}">
                        <span style="font-size:0.72rem; color:#64748b; font-weight:600;">วัน/ปี</span>
                    </div>
                </div>
            `;
        }).join("");

        panel.innerHTML = `
            <div class="staff-leave-settings-header">
                <div>
                    <div style="font-weight:800; font-size:0.9rem; color:#0f172a;">
                        ⚙️ ตั้งค่าโควต้าวันหยุด / วันพัก / วันลา &amp; เลือกรายการที่แสดงใต้ชื่อพนักงาน
                    </div>
                    <div style="font-size:0.75rem; color:#64748b; margin-top:2px;">
                        นับรวมจากตารางงานตาม <strong>รอบปีอ้างอิงวันเริ่มงาน</strong> ของพนักงานแต่ละคน (ไม่รวมวันหยุดประจำสัปดาห์ Day Off • ใส่ 0 = นับจำนวนวันแบบไม่จำกัดโควต้า)
                    </div>
                </div>
                <button type="button" id="btn-close-staff-leave-settings" class="btn btn-sm btn-outline-secondary" style="padding:3px 10px;">✕ ปิด</button>
            </div>
            <div class="staff-leave-settings-grid">
                ${cardsHtml}
            </div>
            <div class="staff-leave-settings-footer">
                <div class="staff-leave-extra-checks">
                    <label>
                        <input type="checkbox" id="chk-staff-leave-show-cycle" ${cfg.showCyclePeriod !== false ? "checked" : ""}>
                        <span>แสดงรอบปีอ้างอิงวันเริ่มงาน</span>
                    </label>
                    <label>
                        <input type="checkbox" id="chk-staff-leave-show-total" ${cfg.showTotalUsed !== false ? "checked" : ""}>
                        <span>แสดงยอดรวมวันลาที่ใช้ทั้งหมดในรอบปี</span>
                    </label>
                </div>
                <div style="display:flex; gap:0.5rem;">
                    <button type="button" id="btn-reset-staff-leave-settings" class="btn btn-sm btn-outline-secondary">↺ คืนค่าเริ่มต้น</button>
                </div>
            </div>
        `;

        const commitFromPanel = () => {
            const next = this.store.getStaffLeaveSettings();
            panel.querySelectorAll(".chk-staff-leave-visible").forEach(chk => {
                next.visibleTypes[chk.dataset.leaveKey] = Boolean(chk.checked);
            });
            panel.querySelectorAll(".staff-leave-quota-input").forEach(inp => {
                const v = Math.max(0, Math.min(365, parseInt(inp.value, 10) || 0));
                next.quotas[inp.dataset.leaveKey] = v;
            });
            const chkCycle = document.getElementById("chk-staff-leave-show-cycle");
            const chkTotal = document.getElementById("chk-staff-leave-show-total");
            if (chkCycle) next.showCyclePeriod = Boolean(chkCycle.checked);
            if (chkTotal) next.showTotalUsed = Boolean(chkTotal.checked);

            this.store.saveStaffLeaveSettings(next);
            this.renderStaffList();
        };

        panel.querySelectorAll(".chk-staff-leave-visible, #chk-staff-leave-show-cycle, #chk-staff-leave-show-total").forEach(el => {
            el.addEventListener("change", commitFromPanel);
        });
        panel.querySelectorAll(".staff-leave-quota-input").forEach(el => {
            el.addEventListener("change", commitFromPanel);
        });

        const btnClose = document.getElementById("btn-close-staff-leave-settings");
        if (btnClose) btnClose.addEventListener("click", () => panel.classList.add("hidden"));

        const btnReset = document.getElementById("btn-reset-staff-leave-settings");
        if (btnReset) {
            btnReset.addEventListener("click", () => {
                if (this.store.getDefaultStaffLeaveSettings) {
                    this.store.saveStaffLeaveSettings(this.store.getDefaultStaffLeaveSettings());
                    this.renderLeaveSettingsPanel();
                    this.renderStaffList();
                }
            });
        }
    }

    // =========================================================================
    // FULL LEAVE RULES & LABOR LAW POLICY MODAL (#modal-leave-rules)
    // =========================================================================
    _bindLeaveRulesModalEvents() {
        if (this._leaveRulesModalBound) return;
        this._leaveRulesModalBound = true;

        const modal = document.getElementById("modal-leave-rules");
        const btnClose = document.getElementById("btn-close-leave-rules");
        const btnCancel = document.getElementById("btn-cancel-leave-rules");
        const btnSave = document.getElementById("btn-save-leave-rule");
        const btnReset = document.getElementById("btn-reset-all-leave-rules");
        const btnAddCustom = document.getElementById("btn-add-custom-leave-type");

        if (btnClose) btnClose.addEventListener("click", () => this.closeLeaveRulesModal());
        if (btnCancel) btnCancel.addEventListener("click", () => this.closeLeaveRulesModal());
        if (modal) {
            modal.addEventListener("click", (e) => {
                if (e.target === modal) this.closeLeaveRulesModal();
            });
        }
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && modal && !modal.classList.contains("hidden")) {
                this.closeLeaveRulesModal();
            }
        });

        if (btnSave) {
            btnSave.addEventListener("click", () => {
                this._saveCurrentLeaveRuleFromEditor(true);
            });
        }

        if (btnReset) {
            btnReset.addEventListener("click", () => {
                if (!confirm("คืนค่าเงื่อนไขวันลาทั้งหมดเป็นค่าเริ่มต้นตามกฎหมายแรงงานหรือไม่?")) return;
                if (this.store && this.store.getDefaultStaffLeaveSettings) {
                    this.store.saveStaffLeaveSettings(this.store.getDefaultStaffLeaveSettings());
                    this._activeLeaveRuleKey = "CO";
                    this._renderLeaveRulesSidebar();
                    this._renderLeaveRuleEditor(this._activeLeaveRuleKey);
                    this.renderStaffList();
                    if (window.rosterManager && window.rosterManager.renderRoster) window.rosterManager.renderRoster();
                    if (window.showToast) window.showToast("↺ คืนค่าเงื่อนไขวันลาตามกฎหมายแรงงานเรียบร้อย", "info");
                }
            });
        }

        if (btnAddCustom) {
            btnAddCustom.addEventListener("click", () => {
                const rawCode = prompt("ระบุรหัสย่อประเภทวันลาใหม่ (เช่น MAT = ลาคลอด, TR = ลาฝึกอบรม, SP = ลาพิเศษ):");
                if (!rawCode) return;
                const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9/_-]/g, "");
                if (!code || code === "OFF" || code === "CD") {
                    alert("ไม่สามารถใช้รหัสนี้ได้ (สงวนไว้สำหรับ Day Off)");
                    return;
                }
                const name = prompt(`ระบุชื่อเรียกของวันลา "${code}":`, `วันลา ${code}`) || `วันลา ${code}`;
                const cfg = this.store.getStaffLeaveSettings();
                if (!cfg.rules[code]) {
                    cfg.rules[code] = {
                        key: code,
                        code: code,
                        name: name.trim(),
                        description: "",
                        bg: "#e0e7ff",
                        color: "#3730a3",
                        payAction: "pay",
                        paySubMode: "normal",
                        payMultiplier: 1.0,
                        deductSubMode: "normal",
                        deductAmount: 0,
                        allowedDays: { MON: true, TUE: true, WED: true, THU: true, FRI: true, SAT: true, SUN: true },
                        weekdayCost: 1,
                        weekendCost: 1,
                        holidayCost: 1,
                        minTenureDays: 0,
                        requireMedCertDays: 0
                    };
                    cfg.quotas[code] = 0;
                    cfg.visibleTypes[code] = true;
                    this.store.saveStaffLeaveSettings(cfg);
                    // Sync to rosterSymbols so it can be selected in Roster
                    if (this.store.rosterSymbols) {
                        this.store.rosterSymbols[code] = {
                            code: code,
                            name: name.trim(),
                            timeRange: "-",
                            hrs: 0,
                            type: "leave",
                            leaveType: code,
                            payMode: "rate",
                            multiplier: 1.0,
                            amount: 0,
                            bg: "#e0e7ff",
                            color: "#3730a3"
                        };
                        this.store.save();
                    }
                }
                this._activeLeaveRuleKey = code;
                this._renderLeaveRulesSidebar();
                this._renderLeaveRuleEditor(code);
                this.renderStaffList();
            });
        }
    }

    openLeaveRulesModal(initialKey = "CO") {
        this._bindLeaveRulesModalEvents();
        const cfg = this.store.getStaffLeaveSettings();
        const keys = Object.keys(cfg.rules || {});
        this._activeLeaveRuleKey = keys.includes(initialKey) ? initialKey : (keys[0] || "CO");
        this._renderLeaveRulesSidebar();
        this._renderLeaveRuleEditor(this._activeLeaveRuleKey);

        const modal = document.getElementById("modal-leave-rules");
        if (modal) {
            modal.classList.remove("hidden");
            if (window.lucide) window.lucide.createIcons();
        }
    }

    closeLeaveRulesModal() {
        const modal = document.getElementById("modal-leave-rules");
        if (modal) modal.classList.add("hidden");
    }

    _getWageBadgeShort(rule) {
        if (!rule) return "จ่ายปกติ";
        if (rule.payAction === "no_pay") return "ไม่จ่าย";
        if (rule.payAction === "deduct") {
            return rule.deductSubMode === "fixed" ? `หัก ฿${Number(rule.deductAmount || 0)}` : "หักปกติ";
        }
        return rule.paySubMode === "multiply" ? `จ่าย ×${Number(rule.payMultiplier || 1)}` : "จ่ายปกติ";
    }

    _evaluateLaborLawAdvice(rule, quota) {
        const issues = [];
        const k = rule.key;
        const q = Number(quota) || 0;
        if (k === "S") {
            if (q > 0 && q < 30) issues.push("พ.ร.บ. คุ้มครองแรงงาน ม.57 กำหนดให้จ่ายค่าจ้างวันลาป่วยได้ไม่เกิน 30 วันทำงาน/ปี (ปัจจุบันตั้งไว้ต่ำกว่า 30 วัน)");
            if (rule.payAction !== "pay") issues.push("วันลาป่วยตามกฎหมาย (ไม่เกิน 30 วัน/ปี) ต้องจ่ายค่าจ้างปกติ ห้ามหักค่าจ้าง");
            if (Number(rule.weekendCost) > 1 || Number(rule.holidayCost) > 1) issues.push("วันลาป่วยควรนับตามวันที่ลาจริง (1 วัน) ไม่ควรคูณเป็น 2 วันในวันเสาร์-อาทิตย์");
        } else if (k === "CO") {
            if (q > 0 && q < 3) issues.push("พ.ร.บ. คุ้มครองแรงงาน ม.34 & ม.57/1 กำหนดสิทธิ์ลากิจจำเป็นอย่างน้อย 3 วันทำงาน/ปี โดยได้รับค่าจ้างปกติ");
            if (rule.payAction !== "pay") issues.push("ลากิจจำเป็นขั้นต่ำ 3 วันทำงาน/ปี ตามกฎหมายต้องได้รับค่าจ้างปกติ");
            if (Number(rule.weekendCost) > 1) issues.push("หมายเหตุ: ตั้งค่านับวันเสาร์-อาทิตย์เป็น " + rule.weekendCost + " วัน — โปรดระวังไม่ให้สิทธิ์ลากิจจริงของพนักงานต่ำกว่า 3 วันทำงาน/ปีตามกฎหมาย");
        } else if (k === "V") {
            if (q > 0 && q < 6) issues.push("พ.ร.บ. คุ้มครองแรงงาน ม.30 กำหนดวันหยุดพักผ่อนประจำปีอย่างน้อย 6 วันทำงาน/ปี (เมื่อทำงานครบ 1 ปี) โดยได้รับค่าจ้างปกติ");
            if (rule.payAction !== "pay") issues.push("วันลาพักร้อนต้องได้รับค่าจ้างปกติตามกฎหมายแรงงาน");
            if (Number(rule.weekendCost) > 1) issues.push("หมายเหตุ: ตั้งค่านับวันเสาร์-อาทิตย์เป็น " + rule.weekendCost + " วัน — โปรดระวังไม่ให้วันลาพักร้อนจริงต่ำกว่า 6 วัน/ปีตามกฎหมาย");
        } else if (k === "PH") {
            if (q > 0 && q < 13) issues.push("พ.ร.บ. คุ้มครองแรงงาน ม.29 กำหนดวันหยุดตามประเพณีไม่น้อยกว่า 13 วัน/ปี (รวมวันแรงงานแห่งชาติ) โดยได้รับค่าจ้างปกติ");
            if (rule.payAction !== "pay") issues.push("วันหยุดตามประเพณีต้องได้รับค่าจ้างปกติตามกฎหมายแรงงาน");
        }
        return issues;
    }

    _renderLeaveRulesSidebar() {
        const listEl = document.getElementById("leave-rules-type-list");
        if (!listEl || !this.store) return;
        const cfg = this.store.getStaffLeaveSettings();
        const rules = cfg.rules || {};

        listEl.innerHTML = Object.keys(rules).map(key => {
            const r = rules[key];
            const q = cfg.quotas[key] !== undefined ? Number(cfg.quotas[key]) : 0;
            const isActive = key === this._activeLeaveRuleKey;
            const wageTxt = this._getWageBadgeShort(r);
            return `
                <button type="button" class="leave-rule-nav-item ${isActive ? "active" : ""}" data-rule-key="${key}">
                    <div style="display:flex; align-items:center; gap:7px; min-width:0;">
                        <span style="background:${r.bg || '#e2e8f0'}; color:${r.color || '#0f172a'}; padding:2px 7px; border-radius:5px; font-size:0.74rem; font-weight:800; flex-shrink:0;">${r.code}</span>
                        <div style="min-width:0;">
                            <div style="font-size:0.82rem; font-weight:700; color:#0f172a; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${r.name}</div>
                            <div style="font-size:0.7rem; color:#64748b;">${q > 0 ? `${q} วัน/ปี` : "ไม่จำกัด"} • ${wageTxt}</div>
                        </div>
                    </div>
                </button>
            `;
        }).join("");

        listEl.querySelectorAll(".leave-rule-nav-item").forEach(btn => {
            btn.addEventListener("click", () => {
                // Auto-save current editor before switching tabs
                this._saveCurrentLeaveRuleFromEditor(false);
                this._activeLeaveRuleKey = btn.dataset.ruleKey;
                this._renderLeaveRulesSidebar();
                this._renderLeaveRuleEditor(this._activeLeaveRuleKey);
            });
        });
    }

    _renderLeaveRuleEditor(key) {
        const editorEl = document.getElementById("leave-rules-editor");
        if (!editorEl || !this.store) return;
        const cfg = this.store.getStaffLeaveSettings();
        const r = cfg.rules[key];
        if (!r) return;

        const quotaVal = cfg.quotas[key] !== undefined ? Number(cfg.quotas[key]) : 0;
        const isVisible = cfg.visibleTypes[key] !== undefined ? Boolean(cfg.visibleTypes[key]) : true;
        const isBuiltIn = ["PH", "V", "CO", "S", "wo"].includes(key);
        const dayItems = [
            { code: "MON", label: "จันทร์" },
            { code: "TUE", label: "อังคาร" },
            { code: "WED", label: "พุธ" },
            { code: "THU", label: "พฤหัส" },
            { code: "FRI", label: "ศุกร์" },
            { code: "SAT", label: "เสาร์" },
            { code: "SUN", label: "อาทิตย์" }
        ];
        const costOptions = [0, 0.5, 1, 2];
        const makeCostOpts = (sel) => costOptions.map(v => `<option value="${v}" ${Number(sel) === v ? "selected" : ""}>นับ ${v} วัน</option>`).join("");

        const lawIssues = this._evaluateLaborLawAdvice(r, quotaVal);
        const lawHtml = lawIssues.length > 0
            ? `<div class="leave-law-alert" id="leave-law-advice-box"><strong>⚖️ ข้อควรระวังตามกฎหมายแรงงาน:</strong><ul style="margin:4px 0 0 18px; padding:0;">${lawIssues.map(i => `<li>${i}</li>`).join("")}</ul></div>`
            : `<div class="leave-law-alert is-ok" id="leave-law-advice-box"><strong>⚖️ ตรวจสอบกฎหมายแรงงาน:</strong> เงื่อนไขที่ตั้งไว้สอดคล้องกับเกณฑ์ขั้นต่ำของ พ.ร.บ. คุ้มครองแรงงาน</div>`;

        editorEl.innerHTML = `
            <!-- Section 1: Basic Info & Description -->
            <div class="leave-rule-section">
                <div class="leave-rule-section-title" style="justify-content: space-between;">
                    <span>🏷️ ข้อมูลประเภทวันลา (${r.code})</span>
                    <div style="display:flex; align-items:center; gap:0.65rem;">
                        <label style="display:inline-flex; align-items:center; gap:5px; font-size:0.78rem; font-weight:700; cursor:pointer; margin:0;">
                            <input type="checkbox" id="lr-visible" ${isVisible ? "checked" : ""} style="accent-color:#2563eb; width:15px; height:15px;">
                            แสดงใต้ชื่อพนักงาน
                        </label>
                        ${!isBuiltIn ? `<button type="button" id="btn-delete-custom-leave-rule" class="btn btn-outline-danger btn-sm" style="padding:2px 8px; font-size:0.74rem;">🗑️ ลบประเภทนี้</button>` : ""}
                    </div>
                </div>
                <div class="leave-rule-grid-2">
                    <div>
                        <label class="form-label" style="font-size:0.78rem; font-weight:700;">ชื่อประเภทวันลา</label>
                        <input type="text" id="lr-name" class="form-control form-control-sm" value="${String(r.name || "").replace(/"/g, "&quot;")}">
                    </div>
                    <div class="leave-rule-grid-2">
                        <div>
                            <label class="form-label" style="font-size:0.78rem; font-weight:700;">โควต้า (วัน/รอบปี)</label>
                            <input type="number" id="lr-quota" min="0" max="365" step="0.5" class="form-control form-control-sm" value="${quotaVal}">
                        </div>
                        <div>
                            <label class="form-label" style="font-size:0.78rem; font-weight:700;">อายุงานขั้นต่ำ (วัน)</label>
                            <input type="number" id="lr-min-tenure" min="0" max="3650" step="1" class="form-control form-control-sm" value="${Number(r.minTenureDays || 0)}" title="เช่น 365 = ต้องทำงานครบ 1 ปีจึงใช้สิทธิ์ได้">
                        </div>
                    </div>
                </div>
                <div style="margin-top:0.65rem;">
                    <label class="form-label" style="font-size:0.78rem; font-weight:700;">คำอธิบาย (${r.code} คืออะไร / เงื่อนไขการใช้งาน)</label>
                    <textarea id="lr-desc" rows="2" class="form-control form-control-sm">${String(r.description || "")}</textarea>
                </div>
            </div>

            <!-- Section 2: Wage Rules -->
            <div class="leave-rule-section">
                <div class="leave-rule-section-title">💰 เงื่อนไขค่าจ้างเมื่อมีการใช้ (ฐานรายวัน = เงินเดือน ÷ 30)</div>

                <div class="leave-wage-option-card ${r.payAction === "pay" ? "is-selected" : ""}">
                    <label style="display:flex; align-items:center; gap:8px; font-weight:800; font-size:0.85rem; cursor:pointer; margin:0;">
                        <input type="radio" name="lr-pay-action" value="pay" ${r.payAction === "pay" ? "checked" : ""}>
                        <span>✅ จ่ายค่าจ้าง</span>
                    </label>
                    <div class="leave-wage-subrow" id="lr-pay-sub-box" style="${r.payAction === "pay" ? "" : "opacity:0.45; pointer-events:none;"}">
                        <label style="display:inline-flex; align-items:center; gap:5px; cursor:pointer; margin:0;">
                            <input type="radio" name="lr-pay-sub" value="normal" ${(r.paySubMode || "normal") === "normal" ? "checked" : ""}>
                            <span>ปกติ (×1 เท่า)</span>
                        </label>
                        <label style="display:inline-flex; align-items:center; gap:5px; cursor:pointer; margin:0;">
                            <input type="radio" name="lr-pay-sub" value="multiply" ${r.paySubMode === "multiply" ? "checked" : ""}>
                            <span>คูณจำนวน:</span>
                            <input type="number" id="lr-pay-mult" min="0.5" max="5" step="0.25" value="${Number(r.payMultiplier || 1.5)}" style="width:68px; padding:2px 6px; border:1px solid #cbd5e1; border-radius:6px; text-align:center; font-weight:700;">
                            <span>เท่า</span>
                        </label>
                    </div>
                </div>

                <div class="leave-wage-option-card ${r.payAction === "no_pay" ? "is-selected" : ""}">
                    <label style="display:flex; align-items:center; gap:8px; font-weight:800; font-size:0.85rem; cursor:pointer; margin:0;">
                        <input type="radio" name="lr-pay-action" value="no_pay" ${r.payAction === "no_pay" ? "checked" : ""}>
                        <span>⏸️ ไม่จ่ายค่าจ้าง</span>
                        <span style="font-size:0.74rem; font-weight:500; color:#64748b;">(รายเดือนหัก 1 วัน = เงินเดือน ÷ 30 • รายชั่วโมงไม่คิดค่าแรง)</span>
                    </label>
                </div>

                <div class="leave-wage-option-card ${r.payAction === "deduct" ? "is-selected" : ""}" style="margin-bottom:0;">
                    <label style="display:flex; align-items:center; gap:8px; font-weight:800; font-size:0.85rem; cursor:pointer; margin:0;">
                        <input type="radio" name="lr-pay-action" value="deduct" ${r.payAction === "deduct" ? "checked" : ""}>
                        <span>🔻 หักค่าจ้าง</span>
                    </label>
                    <div class="leave-wage-subrow" id="lr-deduct-sub-box" style="${r.payAction === "deduct" ? "" : "opacity:0.45; pointer-events:none;"}">
                        <label style="display:inline-flex; align-items:center; gap:5px; cursor:pointer; margin:0;">
                            <input type="radio" name="lr-deduct-sub" value="normal" ${(r.deductSubMode || "normal") === "normal" ? "checked" : ""}>
                            <span>หักปกติ (1 วัน = เงินเดือน ÷ 30)</span>
                        </label>
                        <label style="display:inline-flex; align-items:center; gap:5px; cursor:pointer; margin:0;">
                            <input type="radio" name="lr-deduct-sub" value="fixed" ${r.deductSubMode === "fixed" ? "checked" : ""}>
                            <span>หักเป็นจำนวน:</span>
                            <input type="number" id="lr-deduct-amount" min="0" step="10" value="${Number(r.deductAmount || 0)}" style="width:82px; padding:2px 6px; border:1px solid #cbd5e1; border-radius:6px; text-align:center; font-weight:700;">
                            <span>บาท/วัน</span>
                        </label>
                    </div>
                </div>
            </div>

            <!-- Section 3: Allowed Days & Point Cost per Day Type -->
            <div class="leave-rule-section">
                <div class="leave-rule-section-title">📅 เงื่อนไขตามวันในสัปดาห์ &amp; การนับจำนวนวันหยุดที่ใช้</div>
                <div style="margin-bottom:0.75rem;">
                    <div style="font-size:0.78rem; font-weight:700; color:#334155; margin-bottom:0.4rem;">
                        ${r.code} สามารถใช้หยุดได้ในวัน (หากลงในวันที่ไม่ได้ติ๊ก ระบบจะแสดง Temporary Warning แจ้งเตือน):
                    </div>
                    <div class="leave-days-check-grid">
                        ${dayItems.map(d => `
                            <label class="leave-day-pill">
                                <input type="checkbox" class="lr-allowed-day" data-day="${d.code}" ${r.allowedDays && r.allowedDays[d.code] !== false ? "checked" : ""}>
                                <span>${d.label}</span>
                            </label>
                        `).join("")}
                    </div>
                </div>

                <div class="leave-rule-grid-3">
                    <div>
                        <label class="form-label" style="font-size:0.76rem; font-weight:700;">วันธรรมดา (จ.–ศ.) นับเป็น</label>
                        <select id="lr-weekday-cost" class="form-control form-control-sm">${makeCostOpts(r.weekdayCost !== undefined ? r.weekdayCost : 1)}</select>
                    </div>
                    <div>
                        <label class="form-label" style="font-size:0.76rem; font-weight:700;">วันเสาร์ – อาทิตย์ นับเป็น</label>
                        <select id="lr-weekend-cost" class="form-control form-control-sm">${makeCostOpts(r.weekendCost !== undefined ? r.weekendCost : 1)}</select>
                    </div>
                    <div>
                        <label class="form-label" style="font-size:0.76rem; font-weight:700;">วันหยุดนักขัตฤกษ์ นับเป็น</label>
                        <select id="lr-holiday-cost" class="form-control form-control-sm">${makeCostOpts(r.holidayCost !== undefined ? r.holidayCost : 1)}</select>
                    </div>
                </div>

                <div style="margin-top:0.65rem; display:flex; align-items:center; gap:8px; font-size:0.78rem; color:#334155;">
                    <span style="font-weight:700;">🏥 แจ้งเตือนขอใบรับรองแพทย์เมื่อลาติดกันตั้งแต่:</span>
                    <input type="number" id="lr-med-cert-days" min="0" max="30" value="${Number(r.requireMedCertDays || 0)}" style="width:58px; padding:2px 6px; border:1px solid #cbd5e1; border-radius:6px; text-align:center; font-weight:700;">
                    <span>วันขึ้นไป (0 = ปิด)</span>
                </div>
            </div>

            ${lawHtml}
        `;

        // Interactive toggles for wage cards + live labor law re-check
        const refreshWageCards = () => {
            const act = editorEl.querySelector('input[name="lr-pay-action"]:checked')?.value || "pay";
            editorEl.querySelectorAll(".leave-wage-option-card").forEach(card => {
                const rad = card.querySelector('input[name="lr-pay-action"]');
                card.classList.toggle("is-selected", rad && rad.value === act);
            });
            const paySub = document.getElementById("lr-pay-sub-box");
            const dedSub = document.getElementById("lr-deduct-sub-box");
            if (paySub) { paySub.style.opacity = act === "pay" ? "1" : "0.45"; paySub.style.pointerEvents = act === "pay" ? "auto" : "none"; }
            if (dedSub) { dedSub.style.opacity = act === "deduct" ? "1" : "0.45"; dedSub.style.pointerEvents = act === "deduct" ? "auto" : "none"; }
        };
        editorEl.querySelectorAll('input[name="lr-pay-action"]').forEach(rad => {
            rad.addEventListener("change", refreshWageCards);
        });

        const btnDelCustom = document.getElementById("btn-delete-custom-leave-rule");
        if (btnDelCustom) {
            btnDelCustom.addEventListener("click", () => {
                if (!confirm(`ลบประเภทวันลา "${r.code} (${r.name})" หรือไม่?`)) return;
                const nextCfg = this.store.getStaffLeaveSettings();
                delete nextCfg.rules[key];
                delete nextCfg.quotas[key];
                delete nextCfg.visibleTypes[key];
                this.store.saveStaffLeaveSettings(nextCfg);
                this._activeLeaveRuleKey = "CO";
                this._renderLeaveRulesSidebar();
                this._renderLeaveRuleEditor(this._activeLeaveRuleKey);
                this.renderStaffList();
            });
        }
    }

    _saveCurrentLeaveRuleFromEditor(showFeedback = false) {
        const key = this._activeLeaveRuleKey;
        const editorEl = document.getElementById("leave-rules-editor");
        if (!key || !editorEl || !this.store) return;

        const cfg = this.store.getStaffLeaveSettings();
        const existing = cfg.rules[key];
        if (!existing) return;

        const nameVal = (document.getElementById("lr-name")?.value || existing.name || key).trim();
        const descVal = (document.getElementById("lr-desc")?.value || "").trim();
        const quotaVal = Math.max(0, Math.min(365, parseFloat(document.getElementById("lr-quota")?.value) || 0));
        const minTenure = Math.max(0, parseInt(document.getElementById("lr-min-tenure")?.value, 10) || 0);
        const visibleVal = Boolean(document.getElementById("lr-visible")?.checked);

        const payAction = editorEl.querySelector('input[name="lr-pay-action"]:checked')?.value || "pay";
        const paySubMode = editorEl.querySelector('input[name="lr-pay-sub"]:checked')?.value || "normal";
        const payMultiplier = Math.max(0, parseFloat(document.getElementById("lr-pay-mult")?.value) || 1.0);
        const deductSubMode = editorEl.querySelector('input[name="lr-deduct-sub"]:checked')?.value || "normal";
        const deductAmount = Math.max(0, parseFloat(document.getElementById("lr-deduct-amount")?.value) || 0);

        const allowedDays = {};
        editorEl.querySelectorAll(".lr-allowed-day").forEach(chk => {
            allowedDays[chk.dataset.day] = Boolean(chk.checked);
        });

        const weekdayCost = parseFloat(document.getElementById("lr-weekday-cost")?.value);
        const weekendCost = parseFloat(document.getElementById("lr-weekend-cost")?.value);
        const holidayCost = parseFloat(document.getElementById("lr-holiday-cost")?.value);
        const requireMedCertDays = Math.max(0, parseInt(document.getElementById("lr-med-cert-days")?.value, 10) || 0);

        cfg.rules[key] = {
            ...existing,
            name: nameVal,
            description: descVal,
            payAction,
            paySubMode,
            payMultiplier: paySubMode === "multiply" ? payMultiplier : 1.0,
            deductSubMode,
            deductAmount: deductSubMode === "fixed" ? deductAmount : 0,
            allowedDays,
            weekdayCost: isNaN(weekdayCost) ? 1 : weekdayCost,
            weekendCost: isNaN(weekendCost) ? 1 : weekendCost,
            holidayCost: isNaN(holidayCost) ? 1 : holidayCost,
            minTenureDays: minTenure,
            requireMedCertDays
        };
        cfg.quotas[key] = quotaVal;
        cfg.visibleTypes[key] = visibleVal;

        this.store.saveStaffLeaveSettings(cfg);

        // Sync symbol name in rosterSymbols if present
        if (this.store.rosterSymbols) {
            const symKey = Object.keys(this.store.rosterSymbols).find(sk =>
                sk.toLowerCase() === String(existing.code || key).toLowerCase() ||
                this.store.rosterSymbols[sk]?.leaveType === key
            );
            if (symKey && this.store.rosterSymbols[symKey]) {
                this.store.rosterSymbols[symKey].name = nameVal;
                this.store.save();
            }
        }

        this._renderLeaveRulesSidebar();
        this._renderLeaveRuleEditor(key);
        this.renderStaffList();
        const inlinePanel = document.getElementById("staff-leave-settings-panel");
        if (inlinePanel && !inlinePanel.classList.contains("hidden")) {
            this.renderLeaveSettingsPanel();
        }
        if (window.rosterManager && typeof window.rosterManager.renderRoster === "function") {
            window.rosterManager.renderRoster();
        }
        if (showFeedback && window.showToast) {
            window.showToast(`💾 บันทึกเงื่อนไขวันลา "${existing.code} (${nameVal})" เรียบร้อยแล้ว`, "success");
        }
    }

    renderStaffList() {
        const container = document.getElementById("staff-list-container");
        if (!container) return;

        const allStaff = this.store.getStaffList();
        const totalCountEl = document.getElementById("count-all-staff");
        if (totalCountEl) totalCountEl.textContent = allStaff.length;

        const now = new Date();
        const dayNameMap = {
            MON: "จันทร์",
            TUE: "อังคาร",
            WED: "พุธ",
            THU: "พฤหัส",
            FRI: "ศุกร์",
            SAT: "เสาร์",
            SUN: "อาทิตย์"
        };

        const avatarColors = [
            "#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", 
            "#ec4899", "#06b6d4", "#6366f1", "#14b8a6", "#f97316"
        ];

        // Filter by position / status
        let filteredStaff = allStaff.filter(staff => {
            const isResigned = staff.status === "resigned";
            if (this.currentPositionFilter === "Full-time") {
                return staff.position === "Full-time" && !isResigned;
            } else if (this.currentPositionFilter === "Part-time") {
                return staff.position === "Part-time" && !isResigned;
            } else if (this.currentPositionFilter === "resigned") {
                return isResigned;
            }
            return true;
        });

        // Filter by search keyword
        if (this.currentSearchKeyword) {
            const kw = this.currentSearchKeyword;
            filteredStaff = filteredStaff.filter(staff => {
                const nameMatch = (staff.fullName || "").toLowerCase().includes(kw);
                const nickMatch = (staff.nickname || "").toLowerCase().includes(kw);
                const phoneMatch = (staff.phone || "").toLowerCase().includes(kw);
                const idCardMatch = (staff.idCard || "").toLowerCase().includes(kw);
                const bankAccMatch = (staff.bankAccount || "").toLowerCase().includes(kw);
                return nameMatch || nickMatch || phoneMatch || idCardMatch || bankAccMatch;
            });
        }

        if (filteredStaff.length === 0) {
            container.innerHTML = `
                <div class="card p-4 text-center" style="border: 1px dashed var(--border-color); background: var(--bg-surface);">
                    <div style="opacity: 0.4; margin-bottom: 0.5rem;">
                        <i data-lucide="users" style="width: 40px; height: 40px; margin: 0 auto;"></i>
                    </div>
                    <div class="text-muted" style="font-size: 0.9rem;">
                        ${this.currentSearchKeyword || this.currentPositionFilter !== 'all' ? 'ไม่พบรายชื่อพนักงานที่ตรงกับเงื่อนไขการค้นหา' : 'ยังไม่มีรายชื่อพนักงานในระบบ กรุณากดปุ่ม "+ เพิ่มพนักงานใหม่"'}
                    </div>
                </div>
            `;
            if (window.lucide) window.lucide.createIcons();
            return;
        }

        let html = `
            <div class="table-responsive payroll-table-wrapper">
                <table class="staff-compact-table">
                    <thead>
                        <tr>
                            <th>พนักงาน</th>
                            <th>ตำแหน่ง</th>
                            <th>เบอร์โทร</th>
                            <th>ฐานค่าจ้าง</th>
                            <th style="text-align: center;">วันหยุด</th>
                            <th>บัญชีธนาคาร</th>
                            <th style="text-align: center;">สถานะ</th>
                            <th style="text-align: right; min-width: 140px;">จัดการ</th>
                        </tr>
                    </thead>
                    <tbody>
        `;

        const leaveCfg = (this.store && this.store.getStaffLeaveSettings)
            ? this.store.getStaffLeaveSettings()
            : { quotas: { PH: 13, V: 6, CO: 6, S: 30, wo: 0 }, visibleTypes: { PH: true, V: true, CO: true, S: true, wo: false }, showCyclePeriod: true, showTotalUsed: true };
        const leaveDefs = this.getLeaveTypeDefinitions();
        const visibleLeaveDefs = leaveDefs.filter(d => leaveCfg.visibleTypes[d.key] !== undefined ? Boolean(leaveCfg.visibleTypes[d.key]) : false);
        const shouldRenderLeaveSubrow = visibleLeaveDefs.length > 0 || Boolean(leaveCfg.showCyclePeriod) || Boolean(leaveCfg.showTotalUsed);

        filteredStaff.forEach(staff => {
            const startDate = staff.contractStartDate ? new Date(staff.contractStartDate) : now;
            const diffTime = Math.abs(now - startDate);
            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
            const isOneYearAnniversary = diffDays >= 365;

            const isPartTime = staff.position === "Part-time";
            const isResigned = staff.status === "resigned";

            // Avatar initial and color
            const initials = (staff.nickname || staff.fullName || "ST").substring(0, 2);
            let charCodeSum = 0;
            for (let i = 0; i < (staff.fullName || "").length; i++) {
                charCodeSum += staff.fullName.charCodeAt(i);
            }
            const avatarBg = avatarColors[charCodeSum % avatarColors.length];

            const offDayThai = dayNameMap[staff.weeklyOffDay] || staff.weeklyOffDay || "MON";

            html += `
                <tr class="${shouldRenderLeaveSubrow ? 'staff-main-row ' : ''}${isResigned ? 'opacity-70' : ''}" style="${isResigned ? 'background: rgba(239, 68, 68, 0.03);' : ''}">
                    <td>
                        <div style="display: flex; align-items: center; gap: 0.75rem;">
                            <div class="staff-avatar-sm" style="background-color: ${avatarBg};">
                                ${initials}
                            </div>
                            <div>
                                <div style="font-weight: 700; color: var(--text-main); line-height: 1.25; font-size: 0.88rem;">
                                    ${staff.fullName}
                                    ${isOneYearAnniversary && !isResigned ? `
                                        <span class="badge badge-warning" style="font-size: 0.68rem; padding: 1px 5px; margin-left: 3px;" title="🎉 อายุงานครบ 1 ปี (${diffDays} วัน) ได้รับสิทธิ์พักร้อน 7 วัน">
                                            🎖️ 1 ปี+
                                        </span>
                                    ` : ''}
                                </div>
                                <div style="display: flex; align-items: center; gap: 5px; margin-top: 3px;">
                                    <span class="staff-nickname-chip">ชื่อเล่น: ${staff.nickname || '-'}</span>
                                    ${staff.idCard ? `<span class="font-mono text-muted text-xs" style="opacity: 0.85;">${staff.idCard}</span>` : ''}
                                </div>
                            </div>
                        </div>
                    </td>
                    <td>
                        <span class="pos-badge pos-${(staff.position || 'full-time').toLowerCase().replace(/\s+/g, '-')}">
                            ${staff.position || 'Full-time'}
                        </span>
                    </td>
                    <td>
                        ${staff.phone ? `
                            <a href="tel:${staff.phone}" class="text-main hover:underline" style="font-size: 0.82rem; font-weight: 500; display: inline-flex; align-items: center; gap: 5px; background: var(--bg-muted); padding: 3px 8px; border-radius: 6px; border: 1px solid var(--border-color);">
                                <i data-lucide="phone" style="width: 12px; height: 12px; color: var(--primary);"></i>
                                ${staff.phone}
                            </a>
                        ` : '<span class="text-muted text-xs">-</span>'}
                    </td>
                    <td>
                        <div class="staff-wage-box">
                            ${isPartTime ? `
                                <div class="wage-amount">฿${staff.hourlyWage || 50} <span class="wage-unit text-muted text-xs">/ชม.</span></div>
                                ${staff.specialAllowance ? `<div class="wage-addon">+พิเศษ ฿${staff.specialAllowance.toLocaleString()}</div>` : ''}
                            ` : `
                                <div class="wage-amount">฿${(staff.monthlySalary || 0).toLocaleString()} <span class="wage-unit text-muted text-xs">/ด.</span></div>
                                ${staff.positionAllowance ? `<div class="wage-addon">+ตำแหน่ง ฿${staff.positionAllowance.toLocaleString()}</div>` : ''}
                            `}
                        </div>
                    </td>
                    <td style="text-align: center;">
                        <span class="staff-offday-box">
                            ${offDayThai}
                        </span>
                    </td>
                    <td>
                        <div class="staff-bank-box">
                            <div class="bank-name">
                                <i data-lucide="landmark" style="width: 13px; height: 13px; color: var(--primary); opacity: 0.75;"></i>
                                <span>${staff.bankName || '-'}</span>
                            </div>
                            <div class="bank-acc">${staff.bankAccount || '-'}</div>
                            ${staff.promptPay ? `<div class="text-xs" style="color: #0284c7; font-weight: 600;">PromptPay: ${staff.promptPay}</div>` : ''}
                            ${staff.qrCodeImage ? `<div class="text-xs" style="color: #059669; font-weight: 600;">✓ แนบรูป QR รับเงินแล้ว</div>` : ''}
                        </div>
                    </td>
                    <td style="text-align: center;">
                        ${isResigned ? `
                            <span class="badge" style="background: #fef2f2; color: #dc2626; border: 1px solid #fecaca; font-weight: 700; font-size: 0.72rem; border-radius: 20px; padding: 3px 9px;">ลาออกแล้ว</span>
                        ` : `
                            <span class="badge" style="background: #ecfdf5; color: #059669; border: 1px solid #a7f3d0; font-weight: 700; font-size: 0.72rem; border-radius: 20px; padding: 3px 9px;">กำลังทำงาน</span>
                        `}
                    </td>
                    <td style="text-align: right;">
                        <div style="display: flex; gap: 4px; justify-content: flex-end; align-items: center;">
                            <button type="button" class="btn btn-secondary btn-sm btn-edit-staff" data-id="${staff.id}" title="แก้ไขข้อมูลพนักงาน" style="padding: 4px 8px;">
                                <i data-lucide="edit-2" style="width: 14px; height: 14px;"></i>
                            </button>

                            ${!isResigned ? `
                                <button type="button" class="btn btn-outline-danger btn-sm btn-open-resign" data-id="${staff.id}" title="แจ้งลาออก" style="padding: 4px 8px;">
                                    <i data-lucide="user-x" style="width: 14px; height: 14px;"></i>
                                </button>
                            ` : `
                                <button type="button" class="btn btn-outline-primary btn-sm btn-print-resignation" data-id="${staff.id}" title="พิมพ์หนังสือลาออก" style="padding: 4px 8px;">
                                    <i data-lucide="printer" style="width: 14px; height: 14px;"></i>
                                </button>
                                <button type="button" class="btn btn-outline-secondary btn-sm btn-cancel-resign" data-id="${staff.id}" title="ยกเลิกการลาออก" style="padding: 4px 8px;">
                                    <i data-lucide="rotate-ccw" style="width: 14px; height: 14px;"></i>
                                </button>
                            `}

                            <button type="button" class="btn btn-outline-danger btn-sm btn-delete-staff" data-id="${staff.id}" title="ลบพนักงาน" style="padding: 4px 8px;">
                                <i data-lucide="trash-2" style="width: 14px; height: 14px;"></i>
                            </button>
                        </div>
                    </td>
                </tr>
            `;

            if (shouldRenderLeaveSubrow) {
                const usageInfo = this.calculateStaffCycleLeaveUsage(staff, now);
                const cycleBadgeHtml = leaveCfg.showCyclePeriod
                    ? `<span class="staff-cycle-badge" title="อ้างอิงจากวันที่เริ่มงาน: ${usageInfo.cycle.startIso ? this._formatThaiDateShort(usageInfo.cycle.startIso) : 'ยังไม่ระบุ'}">📅 ${usageInfo.cycle.label}</span>`
                    : "";

                const chipsHtml = visibleLeaveDefs.map(def => {
                    const usedDays = usageInfo.used[def.key] || 0;
                    const quotaDays = leaveCfg.quotas[def.key] !== undefined ? Number(leaveCfg.quotas[def.key]) : 0;
                    if (quotaDays > 0) {
                        const remaining = quotaDays - usedDays;
                        const isOver = remaining < 0;
                        return `
                            <span class="staff-leave-chip ${isOver ? 'is-over' : ''}" title="${def.name}: ใช้ไปแล้ว ${usedDays} วัน จากโควต้า ${quotaDays} วัน/รอบปี">
                                <span class="chip-code" style="background:${def.bg}; color:${def.color};">${def.code}</span>
                                <span>${def.name}: ${usedDays}/${quotaDays} วัน</span>
                                <span class="chip-rem">${isOver ? `(เกิน ${Math.abs(remaining)})` : `(เหลือ ${remaining})`}</span>
                            </span>
                        `;
                    }
                    return `
                        <span class="staff-leave-chip" title="${def.name}: ใช้ไปแล้ว ${usedDays} วันในรอบปีนี้">
                            <span class="chip-code" style="background:${def.bg}; color:${def.color};">${def.code}</span>
                            <span>${def.name}: ${usedDays} วัน</span>
                        </span>
                    `;
                }).join("");

                const totalChipHtml = leaveCfg.showTotalUsed
                    ? `<span class="staff-leave-total-chip" title="รวมวันหยุดพัก/วันลาทุกประเภทในรอบปีนี้ (ไม่รวมวันหยุดประจำสัปดาห์ Day Off)">📊 รวมลา: ${usageInfo.totalUsed} วัน (ไม่รวม Day Off)</span>`
                    : "";

                html += `
                    <tr class="staff-leave-subrow ${isResigned ? 'opacity-70' : ''}">
                        <td colspan="8">
                            <div class="staff-leave-subrow-inner">
                                ${cycleBadgeHtml}
                                ${chipsHtml}
                                ${totalChipHtml}
                            </div>
                        </td>
                    </tr>
                `;
            }
        });

        html += `
                    </tbody>
                </table>
            </div>
        `;

        container.innerHTML = html;

        // Bind Action Buttons
        container.querySelectorAll(".btn-edit-staff").forEach(btn => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-id");
                this.openStaffFormModal(id);
            });
        });

        container.querySelectorAll(".btn-open-resign").forEach(btn => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-id");
                this.openResignationModal(id);
            });
        });

        container.querySelectorAll(".btn-print-resignation").forEach(btn => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-id");
                this.printResignationLetter(id);
            });
        });

        container.querySelectorAll(".btn-cancel-resign").forEach(btn => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-id");
                if (confirm("ยืนยันยกเลิกการลาออกของพนักงานท่านนี้หรือไม่?")) {
                    this.store.cancelStaffResignation(id);
                    this.render();
                    if (window.staffRosterManager) window.staffRosterManager.render();
                    if (window.showToast) window.showToast("ยกเลิกการลาออกเรียบร้อยแล้ว", "success");
                }
            });
        });

        container.querySelectorAll(".btn-delete-staff").forEach(btn => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-id");
                const staff = this.store.getStaff(id);
                const staffName = staff ? staff.fullName : "พนักงาน";
                if (confirm(`คุณต้องการลบข้อมูลพนักงาน "${staffName}" ออกจากระบบหรือไม่?`)) {
                    this.store.deleteStaff(id);
                    this.render();
                    if (window.staffRosterManager) window.staffRosterManager.render();
                    if (window.showToast) window.showToast(`ลบข้อมูล "${staffName}" เรียบร้อยแล้ว`, "info");
                }
            });
        });

        if (window.lucide) window.lucide.createIcons();
    }

    calculateLeaveUsage(staffId, year) {
        let coUsed = 0;
        let sUsed = 0;
        let phUsed = 0;
        let vUsed = 0;
        let woUsed = 0;

        const rosterSchedules = this.store.rosterSchedules || {};
        Object.keys(rosterSchedules).forEach(monthKey => {
            if (monthKey.startsWith(year.toString())) {
                const roster = rosterSchedules[monthKey];
                const active = roster ? (roster.cells ? roster : ((roster.actual && roster.actual.finalized) ? roster.actual : (roster.master || roster))) : null;
                if (active && active.cells && active.cells[staffId]) {
                    const cells = active.cells[staffId];
                    Object.keys(cells).forEach(day => {
                        const val = cells[day];
                        if (val === "CO") coUsed += 1;
                        else if (val === "S") sUsed += 1;
                        else if (val === "PH") phUsed += 1;
                        else if (val === "V") vUsed += 1;
                        else if (val === "w/o") woUsed += 1;
                    });
                }
            }
        });

        return { coUsed, sUsed, phUsed, vUsed, woUsed };
    }

    // ----------------------------------------------------------------------
    // STAFF FORM MODAL (Add / Edit)
    // ----------------------------------------------------------------------
    openStaffFormModal(staffId) {
        const modal = document.getElementById("modal-staff-form");
        if (!modal) return;
        modal.setAttribute("data-staff-id", staffId);

        const titleEl = document.getElementById("modal-staff-form-title");
        const idInput = document.getElementById("staff-form-id");
        const nameInput = document.getElementById("staff-form-name");
        const nickInput = document.getElementById("staff-form-nickname");
        const posSelect = document.getElementById("staff-form-position");
        const phoneInput = document.getElementById("staff-form-phone");
        const idCardInput = document.getElementById("staff-form-idcard");
        const addrInput = document.getElementById("staff-form-address");
        const bankNameSelect = document.getElementById("staff-form-bank-name");
        const bankOtherGroup = document.getElementById("group-staff-bank-other");
        const bankOtherInput = document.getElementById("staff-form-bank-other");
        const bankAccInput = document.getElementById("staff-form-bank-acc");
        const bankAccNameInput = document.getElementById("staff-form-bank-accname");
        const promptPayInput = document.getElementById("staff-form-promptpay");
        const qrFileInput = document.getElementById("staff-form-qr-file");
        const qrClearBtn = document.getElementById("btn-staff-clear-qr-img");
        const qrPreviewWrap = document.getElementById("staff-form-qr-preview-wrap");
        const qrPreviewImg = document.getElementById("staff-form-qr-preview-img");
        const offDaySelect = document.getElementById("staff-form-offday");
        const startInput = document.getElementById("staff-form-startdate");
        const endInput = document.getElementById("staff-form-enddate");
        const autoRenewCheck = document.getElementById("staff-form-autorenew");
        const wageTypeSelect = document.getElementById("staff-form-wage-type");
        const shiftHourlyDetailsGroup = document.getElementById("group-shift-hourly-details");
        const dailyHoursInput = document.getElementById("staff-form-daily-hours");
        const standardDaysInput = document.getElementById("staff-form-standard-days");
        const salaryInput = document.getElementById("staff-form-salary");
        const hourlyInput = document.getElementById("staff-form-hourly");
        const posAllowInput = document.getElementById("staff-form-posallowance");
        const specialAllowInput = document.getElementById("staff-form-specallowance");

        const updateWagePreview = () => {
            const hRate = parseFloat(hourlyInput?.value) || 0;
            const dHrs = parseFloat(dailyHoursInput?.value) || 10;
            const sDays = parseFloat(standardDaysInput?.value) || 26;
            const dailyWage = hRate * dHrs;
            const monthlyBase = sDays * dailyWage;

            const lblDaily = document.getElementById("lbl-preview-daily-wage");
            const lblMonthly = document.getElementById("lbl-preview-monthly-base");
            const lblDeduct = document.getElementById("lbl-preview-deduct-wage");

            if (lblDaily) lblDaily.textContent = `฿${dailyWage.toLocaleString()}`;
            if (lblMonthly) lblMonthly.textContent = `฿${monthlyBase.toLocaleString()}`;
            if (lblDeduct) lblDeduct.textContent = `฿${dailyWage.toLocaleString()}`;

            if (wageTypeSelect && wageTypeSelect.value === "shift_hourly" && salaryInput) {
                salaryInput.value = monthlyBase;
            }
        };

        [hourlyInput, dailyHoursInput, standardDaysInput].forEach(inp => {
            if (inp) {
                inp.oninput = updateWagePreview;
            }
        });

        if (wageTypeSelect) {
            wageTypeSelect.onchange = () => {
                this.toggleWageTypeFields(wageTypeSelect.value);
                updateWagePreview();
            };
        }

        const updateQrPreviewUI = (base64Str) => {
            this.currentFormQrImage = base64Str || "";
            if (base64Str) {
                if (qrPreviewImg) qrPreviewImg.src = base64Str;
                if (qrPreviewWrap) qrPreviewWrap.classList.remove("hidden");
                if (qrClearBtn) qrClearBtn.classList.remove("hidden");
            } else {
                if (qrPreviewImg) qrPreviewImg.src = "";
                if (qrPreviewWrap) qrPreviewWrap.classList.add("hidden");
                if (qrClearBtn) qrClearBtn.classList.add("hidden");
                if (qrFileInput) qrFileInput.value = "";
            }
        };

        if (qrFileInput) {
            qrFileInput.onchange = (e) => {
                const file = e.target.files && e.target.files[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = (ev) => {
                    updateQrPreviewUI(ev.target.result);
                };
                reader.readAsDataURL(file);
            };
        }

        if (qrClearBtn) {
            qrClearBtn.onclick = () => {
                updateQrPreviewUI("");
            };
        }

        if (staffId) {
            const staff = this.store.getStaff(staffId);
            if (!staff) return;
            titleEl.textContent = "แก้ไขข้อมูลพนักงาน";
            idInput.value = staff.id;
            nameInput.value = staff.fullName || "";
            nickInput.value = staff.nickname || "";
            posSelect.value = staff.position || "Full-time";
            phoneInput.value = staff.phone || "";
            idCardInput.value = staff.idCard || "";
            addrInput.value = staff.address || "";

            // Populate Bank Name dropdown and custom text input if needed
            const savedBank = staff.bankName || "";
            let isMatched = false;
            if (bankNameSelect) {
                for (let i = 0; i < bankNameSelect.options.length; i++) {
                    if (bankNameSelect.options[i].value === savedBank) {
                        bankNameSelect.selectedIndex = i;
                        isMatched = true;
                        break;
                    }
                }
                if (!isMatched && savedBank) {
                    bankNameSelect.value = "OTHER";
                    if (bankOtherGroup) bankOtherGroup.classList.remove("hidden");
                    if (bankOtherInput) bankOtherInput.value = savedBank;
                } else {
                    if (bankOtherGroup) bankOtherGroup.classList.add("hidden");
                    if (bankOtherInput) bankOtherInput.value = "";
                }
            }

            bankAccInput.value = staff.bankAccount || "";
            bankAccNameInput.value = staff.bankAccountName || staff.fullName || "";
            if (promptPayInput) promptPayInput.value = staff.promptPay || "";
            updateQrPreviewUI(staff.qrCodeImage || "");
            offDaySelect.value = staff.weeklyOffDay || "MON";
            startInput.value = staff.contractStartDate || "";
            endInput.value = staff.contractEndDate || "";
            if (autoRenewCheck) autoRenewCheck.checked = staff.autoRenew !== false;

            const wType = staff.wageType || (staff.position === "Part-time" ? "shift_hourly" : "monthly");
            if (wageTypeSelect) wageTypeSelect.value = wType;
            if (dailyHoursInput) dailyHoursInput.value = staff.dailyHours || 10;
            if (standardDaysInput) standardDaysInput.value = staff.standardDays || 26;
            salaryInput.value = staff.monthlySalary || 0;
            hourlyInput.value = staff.hourlyWage || 30;
            posAllowInput.value = staff.positionAllowance || 0;
            specialAllowInput.value = staff.specialAllowance || 0;

            this.toggleWageTypeFields(wType);
            updateWagePreview();
        } else {
            titleEl.textContent = "เพิ่มพนักงานใหม่";
            idInput.value = "";
            nameInput.value = "";
            nickInput.value = "";
            posSelect.value = "Full-time";
            phoneInput.value = "";
            idCardInput.value = "";
            addrInput.value = "";
            if (bankNameSelect) bankNameSelect.value = "กสิกรไทย (KBANK)";
            if (bankOtherGroup) bankOtherGroup.classList.add("hidden");
            if (bankOtherInput) bankOtherInput.value = "";
            bankAccInput.value = "";
            bankAccNameInput.value = "";
            if (promptPayInput) promptPayInput.value = "";
            updateQrPreviewUI("");
            offDaySelect.value = "MON";
            startInput.value = new Date().toISOString().split("T")[0];
            endInput.value = "";
            if (autoRenewCheck) autoRenewCheck.checked = true;

            if (wageTypeSelect) wageTypeSelect.value = "monthly";
            if (dailyHoursInput) dailyHoursInput.value = 10;
            if (standardDaysInput) standardDaysInput.value = 26;
            salaryInput.value = 16000;
            hourlyInput.value = 30;
            posAllowInput.value = 0;
            specialAllowInput.value = 500;

            this.toggleWageTypeFields("monthly");
            updateWagePreview();
        }

        this.togglePositionFields(posSelect.value);
        modal.classList.remove("hidden");
    }

    toggleWageTypeFields(wageType) {
        const isShiftHourly = wageType === "shift_hourly";
        const detailsGroup = document.getElementById("group-shift-hourly-details");
        const salaryGroup = document.getElementById("group-monthly-salary");

        if (detailsGroup) {
            if (isShiftHourly) {
                detailsGroup.classList.remove("hidden");
            } else {
                detailsGroup.classList.add("hidden");
            }
        }
        if (salaryGroup) {
            salaryGroup.style.display = isShiftHourly ? "none" : "block";
        }
    }

    togglePositionFields(position) {
        const isPartTime = position === "Part-time";
        const posAllowGroup = document.getElementById("group-position-allowance");
        const endDateGroup = document.getElementById("group-contract-enddate");
        const wageTypeSelect = document.getElementById("staff-form-wage-type");

        if (isPartTime && wageTypeSelect && wageTypeSelect.value !== "shift_hourly") {
            wageTypeSelect.value = "shift_hourly";
            this.toggleWageTypeFields("shift_hourly");
        }

        if (posAllowGroup) posAllowGroup.style.display = isPartTime ? "none" : "block";
        if (endDateGroup) endDateGroup.style.display = isPartTime ? "block" : "none";
    }

    saveStaffFromForm() {
        const id = document.getElementById("staff-form-id").value;
        const fullName = document.getElementById("staff-form-name").value.trim();
        const nickname = document.getElementById("staff-form-nickname").value.trim();
        const position = document.getElementById("staff-form-position").value;
        const phone = document.getElementById("staff-form-phone").value.trim();
        const idCard = document.getElementById("staff-form-idcard").value.trim();
        const address = document.getElementById("staff-form-address").value.trim();
        
        let bankName = "";
        const bankNameSelect = document.getElementById("staff-form-bank-name");
        const bankOtherInput = document.getElementById("staff-form-bank-other");
        if (bankNameSelect) {
            if (bankNameSelect.value === "OTHER") {
                bankName = bankOtherInput ? bankOtherInput.value.trim() || "อื่นๆ" : "อื่นๆ";
            } else {
                bankName = bankNameSelect.value;
            }
        }

        const bankAccount = document.getElementById("staff-form-bank-acc").value.trim();
        const bankAccountName = document.getElementById("staff-form-bank-accname").value.trim() || fullName;
        const promptPay = (document.getElementById("staff-form-promptpay")?.value || "").trim();
        const qrCodeImage = this.currentFormQrImage || "";
        const weeklyOffDay = document.getElementById("staff-form-offday").value;
        const contractStartDate = document.getElementById("staff-form-startdate").value;
        const contractEndDate = document.getElementById("staff-form-enddate").value;
        const autoRenew = document.getElementById("staff-form-autorenew") ? document.getElementById("staff-form-autorenew").checked : true;
        
        const wageType = (document.getElementById("staff-form-wage-type")?.value) || "monthly";
        const dailyHours = parseFloat(document.getElementById("staff-form-daily-hours")?.value) || 10;
        const standardDays = parseFloat(document.getElementById("staff-form-standard-days")?.value) || 26;
        const hourlyWage = parseFloat(document.getElementById("staff-form-hourly")?.value) || 30;

        let monthlySalary = parseFloat(document.getElementById("staff-form-salary").value) || 0;
        if (wageType === "shift_hourly") {
            monthlySalary = standardDays * (dailyHours * hourlyWage);
        }

        const positionAllowance = parseFloat(document.getElementById("staff-form-posallowance").value) || 0;
        const specialAllowance = parseFloat(document.getElementById("staff-form-specallowance").value) || 0;

        if (!fullName) {
            alert("กรุณากรอกชื่อ-นามสกุลของพนักงาน");
            return;
        }

        const staffData = {
            id: id || undefined,
            fullName,
            nickname,
            position,
            phone,
            idCard,
            address,
            bankName,
            bankAccount,
            bankAccountName,
            promptPay,
            qrCodeImage,
            weeklyOffDay,
            contractStartDate,
            contractEndDate,
            autoRenew,
            wageType,
            dailyHours,
            standardDays,
            monthlySalary,
            hourlyWage,
            positionAllowance,
            specialAllowance
        };

        this.store.saveStaff(staffData);
        this.closeModal("modal-staff-form");
        this.render();
        if (window.staffRosterManager) window.staffRosterManager.render();
        if (window.showToast) {
            window.showToast(`บันทึกข้อมูลพนักงาน "${fullName}" เรียบร้อยแล้ว`, "success");
        }
    }

    // ----------------------------------------------------------------------
    // RESIGNATION SYSTEM
    // ----------------------------------------------------------------------
    openResignationModal(staffId) {
        const staff = this.store.getStaff(staffId);
        if (!staff) return;

        this.selectedStaffForResign = staff;
        const modal = document.getElementById("modal-staff-resignation");
        if (!modal) return;
        modal.setAttribute("data-staff-id", staffId);

        document.getElementById("resign-staff-name").textContent = `${staff.fullName} (${staff.nickname || ''})`;
        document.getElementById("resign-staff-position").textContent = staff.position;
        document.getElementById("resign-last-day").value = new Date().toISOString().split("T")[0];
        document.getElementById("resign-reason").value = "";

        const btnConfirm = document.getElementById("btn-confirm-resignation");
        if (btnConfirm) {
            btnConfirm.onclick = () => {
                const lastDay = document.getElementById("resign-last-day").value;
                const reason = document.getElementById("resign-reason").value.trim();
                if (!lastDay) {
                    alert("กรุณาระบุวันทำงานสุดท้าย (Last Day)");
                    return;
                }
                this.store.submitStaffResignation(staff.id, lastDay, reason);
                this.closeModal("modal-staff-resignation");
                this.render();
                if (window.staffRosterManager) window.staffRosterManager.render();
                alert(`บันทึกการลาออกของ ${staff.fullName} เรียบร้อยแล้ว สามารถกดพิมพ์ใบลาออกได้ทันที`);
            };
        }

        modal.classList.remove("hidden");
    }

    printResignationLetter(staffId) {
        const staff = this.store.getStaff(staffId);
        if (!staff) return;

        const printWindow = window.open("", "_blank", "width=850,height=1100");
        if (!printWindow) {
            alert("กรุณาอนุญาต Pop-up เพื่อเปิดหน้าพิมพ์ใบลาออก");
            return;
        }

        const now = new Date();
        const dateFormatted = now.toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric" });
        const lastDayFormatted = staff.lastDay ? new Date(staff.lastDay).toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric" }) : "-";

        const letterHtml = `
            <!DOCTYPE html>
            <html lang="th">
            <head>
                <meta charset="UTF-8">
                <title>หนังสือขอลาออกจากการเป็นพนักงาน - ${staff.fullName}</title>
                <style>
                    @page {
                        size: A4 portrait;
                        margin: 20mm;
                    }
                    body {
                        font-family: 'Prompt', 'TH Sarabun New', Tahoma, sans-serif;
                        font-size: 14pt;
                        line-height: 1.6;
                        color: #000;
                        margin: 0;
                        padding: 20px;
                    }
                    .doc-header {
                        text-align: center;
                        margin-bottom: 25px;
                    }
                    .doc-title {
                        font-size: 18pt;
                        font-weight: bold;
                        text-decoration: underline;
                    }
                    .doc-date {
                        text-align: right;
                        margin-bottom: 20px;
                    }
                    .doc-section {
                        margin-bottom: 15px;
                    }
                    .indent {
                        text-indent: 40px;
                    }
                    .signature-grid {
                        display: flex;
                        justify-content: space-between;
                        margin-top: 50px;
                        padding: 0 30px;
                    }
                    .sign-box {
                        text-align: center;
                        width: 250px;
                    }
                    .sign-line {
                        margin-top: 50px;
                        border-bottom: 1px dotted #000;
                    }
                </style>
            </head>
            <body>
                <div class="doc-header">
                    <div class="doc-title">หนังสือขอลาออกจากการเป็นพนักงาน</div>
                    <div>Nimbus Coffee & Chill</div>
                </div>

                <div class="doc-date">
                    เขียนที่ ร้าน Nimbus Coffee & Chill<br>
                    วันที่ ${dateFormatted}
                </div>

                <div class="doc-section">
                    <strong>เรื่อง:</strong> ขอลาออกจากการเป็นพนักงาน<br>
                    <strong>เรียน:</strong> ผู้จัดการฝ่ายทรัพยากรบุคคล / เจ้าของกิจการ ร้าน Nimbus Coffee & Chill
                </div>

                <div class="doc-section indent">
                    ข้าพเจ้า <strong>${staff.fullName}</strong> (ชื่อเล่น: ${staff.nickname || '-'}) 
                    เลขประจำตัวประชาชน <strong>${staff.idCard || '-'}</strong>
                    ปัจจุบันดำรงตำแหน่ง <strong>${staff.position}</strong> 
                    เริ่มเข้าปฏิบัติงานตั้งแต่วันที่ <strong>${staff.contractStartDate || '-'}</strong>
                    ที่อยู่ตามทะเบียนบ้าน <strong>${staff.address || '-'}</strong> เบอร์โทรศัพท์ <strong>${staff.phone || '-'}</strong>
                </div>

                <div class="doc-section indent">
                    มีความประสงค์ขอลาออกจากการเป็นพนักงานของ ร้าน Nimbus Coffee & Chill เนื่องด้วยเหตุผล 
                    <strong>${staff.resignationReason || 'มีความจำเป็นส่วนตัว'}</strong> 
                    โดยขอให้การลาออกมีผลตั้งแต่วันที่ <strong>${lastDayFormatted}</strong> เป็นต้นไป
                </div>

                <div class="doc-section indent">
                    ทั้งนี้ ข้าพเจ้าได้ดำเนินการส่งมอบงาน ทรัพย์สิน และหน้าที่ความรับผิดชอบให้แก่ทางร้านเป็นที่เรียบร้อยแล้ว และขอขอบพระคุณที่ได้มอบโอกาสและประสบการณ์ที่ดีตลอดระยะเวลาการทำงานที่ผ่านมา
                </div>

                <div class="signature-grid">
                    <div class="sign-box">
                        <div>ขอแสดงความนับถือ</div>
                        <div class="sign-line"></div>
                        <div style="margin-top: 8px;">( ${staff.fullName} )</div>
                        <div>ผู้ขอลาออก</div>
                    </div>

                    <div class="sign-box">
                        <div>ผู้อนุมัติ / รับทราบ</div>
                        <div class="sign-line"></div>
                        <div style="margin-top: 8px;">( ............................................................ )</div>
                        <div>ผู้จัดการฝ่ายบุคคล / เจ้าของกิจการ</div>
                    </div>
                </div>

                <script>
                    window.onload = function() {
                        window.print();
                    };
                </script>
            </body>
            </html>
        `;

        printWindow.document.open();
        printWindow.document.write(letterHtml);
        printWindow.document.close();
    }

    // ----------------------------------------------------------------------
    // PAYROLL & SCAN PAYOUT MODAL
    // ----------------------------------------------------------------------
    renderPayrollTable() {
        this.renderPayrollHistory();
    }

    // ----------------------------------------------------------------------
    // PAYROLL PAYMENT RECORDS & HISTORY SYSTEM
    // ----------------------------------------------------------------------
    getThaiMonthName(monthIndex, isShort = false) {
        const thaiMonths = [
            "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
            "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"
        ];
        const thaiMonthsShort = [
            "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
            "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."
        ];
        return isShort ? thaiMonthsShort[monthIndex] : thaiMonths[monthIndex];
    }

    formatMonthKeyToThai(monthKey, isShort = false) {
        if (!monthKey) return "-";
        const parts = monthKey.split("-");
        if (parts.length < 2) return monthKey;
        const y = parseInt(parts[0], 10);
        const m = parseInt(parts[1], 10);
        const thaiYear = y + 543;
        const name = this.getThaiMonthName(m - 1, isShort);
        return isShort ? `${name} ${thaiYear.toString().slice(-2)}` : `${name} ${thaiYear}`;
    }

    formatThaiDateTime(isoStr) {
        if (!isoStr) return "-";
        try {
            const d = new Date(isoStr);
            if (isNaN(d.getTime())) return isoStr;
            const day = d.getDate();
            const m = this.getThaiMonthName(d.getMonth(), true);
            const thaiYear = (d.getFullYear() + 543).toString().slice(-2);
            const hh = String(d.getHours()).padStart(2, "0");
            const mm = String(d.getMinutes()).padStart(2, "0");
            return `${day} ${m} ${thaiYear} ${hh}:${mm} น.`;
        } catch (e) {
            return isoStr;
        }
    }

    getPeriodLabel(period) {
        if (period === "1-15") return "งวดที่ 1 (1 - 15)";
        if (period === "16-end") return "งวดที่ 2 (16 - สิ้นเดือน)";
        if (period === "full") return "รวมทั้งเดือน (1 - สิ้นเดือน)";
        return period || "-";
    }

    getAllPayrollRecords() {
        const allRecords = [];
        const paymentsObj = this.store.payrollPayments || {};
        const staffList = this.store.getStaffList();
        const staffMap = {};
        staffList.forEach(s => { staffMap[s.id] = s; });

        Object.keys(paymentsObj).forEach(monthKey => {
            const monthData = paymentsObj[monthKey];
            if (!monthData || typeof monthData !== 'object') return;
            Object.keys(monthData).forEach(period => {
                const periodData = monthData[period];
                if (!periodData || typeof periodData !== 'object') return;
                Object.keys(periodData).forEach(staffId => {
                    const record = periodData[staffId];
                    if (!record || !record.paid) return;
                    const staff = staffMap[staffId] || { id: staffId, fullName: "พนักงาน (ลบแล้ว)", nickname: "-" };

                    let netAmount = record.netAmount;
                    if (netAmount === undefined || netAmount === null || isNaN(netAmount)) {
                        try {
                            const roster = this.store.getRoster(monthKey);
                            const active = roster.cells ? roster : ((roster.actual && roster.actual.finalized) ? roster.actual : (roster.master || roster));
                            const calc = this.calculatePayrollForStaff(staff, active, monthKey, period);
                            netAmount = calc.netPay;
                        } catch (e) {
                            netAmount = 0;
                        }
                    }

                    allRecords.push({
                        monthKey,
                        period,
                        staffId,
                        staff,
                        netAmount: parseFloat(netAmount) || 0,
                        paidAt: record.paidAt || "",
                        slipImage: record.slipImage || null,
                        note: record.note || "",
                        driveSynced: !!record.driveSynced,
                        driveUrl: record.driveUrl || ""
                    });
                });
            });
        });

        // Sort latest paidAt first
        allRecords.sort((a, b) => {
            const timeA = a.paidAt ? new Date(a.paidAt).getTime() : 0;
            const timeB = b.paidAt ? new Date(b.paidAt).getTime() : 0;
            return timeB - timeA;
        });

        return allRecords;
    }

    renderPayrollHistory() {
        const allRecords = this.getAllPayrollRecords();
        const now = new Date();
        const curYear = now.getFullYear();
        const curMonth = now.getMonth();
        const curMonthKey = `${curYear}-${String(curMonth + 1).padStart(2, "0")}`;

        // Previous month key
        const lastMonthDate = new Date(curYear, curMonth - 1, 1);
        const lastMonthKey = `${lastMonthDate.getFullYear()}-${String(lastMonthDate.getMonth() + 1).padStart(2, "0")}`;

        // Calculations for Current Month
        const curMonthRecords = allRecords.filter(r => r.monthKey === curMonthKey);
        const curMonthTotal = curMonthRecords.reduce((sum, r) => sum + r.netAmount, 0);
        const p1Records = curMonthRecords.filter(r => r.period === "1-15");
        const p1Total = p1Records.reduce((sum, r) => sum + r.netAmount, 0);
        const p1Slips = p1Records.filter(r => !!r.slipImage).length;
        const p2Records = curMonthRecords.filter(r => r.period === "16-end");
        const p2Total = p2Records.reduce((sum, r) => sum + r.netAmount, 0);
        const p2Slips = p2Records.filter(r => !!r.slipImage).length;
        const curMonthPeriodsCount = (p1Records.length > 0 ? 1 : 0) + (p2Records.length > 0 ? 1 : 0);

        // Calculations for Last Month
        const lastMonthRecords = allRecords.filter(r => r.monthKey === lastMonthKey);
        const lastMonthTotal = lastMonthRecords.reduce((sum, r) => sum + r.netAmount, 0);
        const lastP1Records = lastMonthRecords.filter(r => r.period === "1-15");
        const lastP1Total = lastP1Records.reduce((sum, r) => sum + r.netAmount, 0);
        const lastP1Slips = lastP1Records.filter(r => !!r.slipImage).length;
        const lastP2Records = lastMonthRecords.filter(r => r.period === "16-end");
        const lastP2Total = lastP2Records.reduce((sum, r) => sum + r.netAmount, 0);
        const lastP2Slips = lastP2Records.filter(r => !!r.slipImage).length;
        const lastMonthPeriodsCount = (lastP1Records.length > 0 ? 1 : 0) + (lastP2Records.length > 0 ? 1 : 0);

        // All-Time Aggregates
        const allTimeTotal = allRecords.reduce((sum, r) => sum + r.netAmount, 0);
        const totalSlips = allRecords.filter(r => !!r.slipImage).length;
        const driveSyncedCount = allRecords.filter(r => !!r.driveSynced).length;

        // Render Unified Balanced 3-Column Cards
        const statsContainer = document.getElementById("payroll-history-stats-cards");
        if (statsContainer) {
            statsContainer.innerHTML = `
                <!-- CARD 1: เดือนปัจจุบัน (ตุลาคม) -->
                <div class="summary-month-card current">
                    <div>
                        <div class="summary-card-header">
                            <div>
                                <span class="badge badge-primary" style="font-size: 0.68rem; padding: 2px 7px;">เดือนนี้</span>
                                <div class="summary-card-title mt-1">
                                    <span>${this.formatMonthKeyToThai(curMonthKey, true)}</span>
                                </div>
                            </div>
                            <div class="summary-card-icon">
                                <i data-lucide="calendar-check"></i>
                            </div>
                        </div>

                        <div class="summary-card-value-block">
                            <div class="summary-card-value text-primary">
                                ฿${curMonthTotal.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                            </div>
                            <div class="summary-card-sub">
                                ${curMonthPeriodsCount > 0 ? `จ่ายแล้ว <strong class="text-success">${curMonthPeriodsCount} งวด</strong> (${curMonthRecords.length} คน)` : 'ยังไม่มีบันทึกการจ่ายเดือนนี้'}
                            </div>
                        </div>

                        <div class="summary-card-divider"></div>

                        <div class="summary-card-periods">
                            <div class="monthly-period-item ${p1Records.length > 0 ? 'is-paid' : ''}" data-month="${curMonthKey}" data-period="1-15" style="cursor: pointer;" title="คลิกเพื่อกรองดูรายการงวดที่ 1">
                                <div>
                                    <div style="display: flex; align-items: center; gap: 6px;">
                                        <span class="period-dot ${p1Records.length > 0 ? 'bg-success' : 'bg-muted'}"></span>
                                        <strong style="color: var(--text-main);">งวดที่ 1 (1 - 15)</strong>
                                    </div>
                                    <div class="text-xs text-muted" style="margin-left: 13px;">
                                        ${p1Records.length > 0 ? `${p1Records.length} คน (สลิป ${p1Slips} ใบ)` : 'ยังไม่มีการชำระ'}
                                    </div>
                                </div>
                                <div style="text-align: right;">
                                    <div class="font-bold ${p1Total > 0 ? 'text-success' : 'text-muted'}">
                                        ฿${p1Total.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                                    </div>
                                    ${p1Records.length > 0 ? '<span class="badge badge-success" style="font-size: 0.62rem; padding: 1px 6px;">จ่ายแล้ว</span>' : '<span class="badge badge-light text-muted" style="font-size: 0.62rem; padding: 1px 6px;">รอดำเนินการ</span>'}
                                </div>
                            </div>

                            <div class="monthly-period-item ${p2Records.length > 0 ? 'is-paid' : ''}" data-month="${curMonthKey}" data-period="16-end" style="cursor: pointer;" title="คลิกเพื่อกรองดูรายการงวดที่ 2">
                                <div>
                                    <div style="display: flex; align-items: center; gap: 6px;">
                                        <span class="period-dot ${p2Records.length > 0 ? 'bg-success' : 'bg-muted'}"></span>
                                        <strong style="color: var(--text-main);">งวดที่ 2 (16 - สิ้นเดือน)</strong>
                                    </div>
                                    <div class="text-xs text-muted" style="margin-left: 13px;">
                                        ${p2Records.length > 0 ? `${p2Records.length} คน (สลิป ${p2Slips} ใบ)` : 'ยังไม่มีการชำระ'}
                                    </div>
                                </div>
                                <div style="text-align: right;">
                                    <div class="font-bold ${p2Total > 0 ? 'text-success' : 'text-muted'}">
                                        ฿${p2Total.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                                    </div>
                                    ${p2Records.length > 0 ? '<span class="badge badge-success" style="font-size: 0.62rem; padding: 1px 6px;">จ่ายแล้ว</span>' : '<span class="badge badge-light text-muted" style="font-size: 0.62rem; padding: 1px 6px;">รอดำเนินการ</span>'}
                                </div>
                            </div>
                        </div>
                    </div>

                    <div style="margin-top: 0.5rem; border-top: 1px solid var(--border-color); padding-top: 0.65rem;">
                        <button type="button" class="btn btn-sm btn-outline-primary btn-quick-filter-month" data-month="${curMonthKey}" style="width: 100%; font-size: 0.78rem; justify-content: center; font-weight: 600; padding: 4px 8px;">
                            <i data-lucide="filter" style="width: 13px; height: 13px;"></i> กรองดูรายการเดือนนี้
                        </button>
                    </div>
                </div>

                <!-- CARD 2: เดือนที่แล้ว (กันยายน) -->
                <div class="summary-month-card last">
                    <div>
                        <div class="summary-card-header">
                            <div>
                                <span class="badge badge-secondary" style="font-size: 0.68rem; padding: 2px 7px;">เดือนที่แล้ว</span>
                                <div class="summary-card-title mt-1">
                                    <span>${this.formatMonthKeyToThai(lastMonthKey, true)}</span>
                                </div>
                            </div>
                            <div class="summary-card-icon">
                                <i data-lucide="history"></i>
                            </div>
                        </div>

                        <div class="summary-card-value-block">
                            <div class="summary-card-value text-success">
                                ฿${lastMonthTotal.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                            </div>
                            <div class="summary-card-sub">
                                ${lastMonthPeriodsCount > 0 ? `จ่ายแล้ว <strong class="text-success">${lastMonthPeriodsCount} งวด</strong> (${lastMonthRecords.length} คน)` : 'ยังไม่มีการจ่ายค่าจ้างเดือนที่แล้ว'}
                            </div>
                        </div>

                        <div class="summary-card-divider"></div>

                        <div class="summary-card-periods">
                            <div class="monthly-period-item ${lastP1Records.length > 0 ? 'is-paid' : ''}" data-month="${lastMonthKey}" data-period="1-15" style="cursor: pointer;" title="คลิกเพื่อกรองดูรายการงวดที่ 1">
                                <div>
                                    <div style="display: flex; align-items: center; gap: 6px;">
                                        <span class="period-dot ${lastP1Records.length > 0 ? 'bg-success' : 'bg-muted'}"></span>
                                        <strong style="color: var(--text-main);">งวดที่ 1 (1 - 15)</strong>
                                    </div>
                                    <div class="text-xs text-muted" style="margin-left: 13px;">
                                        ${lastP1Records.length > 0 ? `${lastP1Records.length} คน (สลิป ${lastP1Slips} ใบ)` : 'ยังไม่มีการชำระ'}
                                    </div>
                                </div>
                                <div style="text-align: right;">
                                    <div class="font-bold ${lastP1Total > 0 ? 'text-success' : 'text-muted'}">
                                        ฿${lastP1Total.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                                    </div>
                                    ${lastP1Records.length > 0 ? '<span class="badge badge-success" style="font-size: 0.62rem; padding: 1px 6px;">จ่ายแล้ว</span>' : '<span class="badge badge-light text-muted" style="font-size: 0.62rem; padding: 1px 6px;">รอดำเนินการ</span>'}
                                </div>
                            </div>

                            <div class="monthly-period-item ${lastP2Records.length > 0 ? 'is-paid' : ''}" data-month="${lastMonthKey}" data-period="16-end" style="cursor: pointer;" title="คลิกเพื่อกรองดูรายการงวดที่ 2">
                                <div>
                                    <div style="display: flex; align-items: center; gap: 6px;">
                                        <span class="period-dot ${lastP2Records.length > 0 ? 'bg-success' : 'bg-muted'}"></span>
                                        <strong style="color: var(--text-main);">งวดที่ 2 (16 - สิ้นเดือน)</strong>
                                    </div>
                                    <div class="text-xs text-muted" style="margin-left: 13px;">
                                        ${lastP2Records.length > 0 ? `${lastP2Records.length} คน (สลิป ${lastP2Slips} ใบ)` : 'ยังไม่มีการชำระ'}
                                    </div>
                                </div>
                                <div style="text-align: right;">
                                    <div class="font-bold ${lastP2Total > 0 ? 'text-success' : 'text-muted'}">
                                        ฿${lastP2Total.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                                    </div>
                                    ${lastP2Records.length > 0 ? '<span class="badge badge-success" style="font-size: 0.62rem; padding: 1px 6px;">จ่ายแล้ว</span>' : '<span class="badge badge-light text-muted" style="font-size: 0.62rem; padding: 1px 6px;">รอดำเนินการ</span>'}
                                </div>
                            </div>
                        </div>
                    </div>

                    <div style="margin-top: 0.5rem; border-top: 1px solid var(--border-color); padding-top: 0.65rem;">
                        <button type="button" class="btn btn-sm btn-outline-secondary btn-quick-filter-month" data-month="${lastMonthKey}" style="width: 100%; font-size: 0.78rem; justify-content: center; font-weight: 600; padding: 4px 8px;">
                            <i data-lucide="filter" style="width: 13px; height: 13px;"></i> กรองดูรายการเดือนที่แล้ว
                        </button>
                    </div>
                </div>

                <!-- CARD 3: ภาพรวมสะสมทั้งหมด -->
                <div class="summary-month-card all-time">
                    <div>
                        <div class="summary-card-header">
                            <div>
                                <span class="badge" style="background: #eef2ff; color: #4f46e5; border: 1px solid #e0e7ff; font-size: 0.68rem; padding: 2px 7px;">สะสมทั้งหมด</span>
                                <div class="summary-card-title mt-1">
                                    <span>สถิติรวมในระบบ</span>
                                </div>
                            </div>
                            <div class="summary-card-icon">
                                <i data-lucide="wallet"></i>
                            </div>
                        </div>

                        <div class="summary-card-value-block">
                            <div class="summary-card-value" style="color: #4f46e5;">
                                ฿${allTimeTotal.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                            </div>
                            <div class="summary-card-sub">
                                รวม <strong>${allRecords.length} รายการ</strong> ที่บันทึกไว้ในระบบ
                            </div>
                        </div>

                        <div class="summary-card-divider"></div>

                        <div class="summary-card-periods">
                            <div class="monthly-period-item" style="cursor: default;">
                                <div>
                                    <div style="display: flex; align-items: center; gap: 6px;">
                                        <span class="period-dot bg-success"></span>
                                        <strong style="color: var(--text-main);">สลิปหลักฐานโอนเงิน</strong>
                                    </div>
                                    <div class="text-xs text-muted" style="margin-left: 13px;">
                                        มีรูปสลิป ${totalSlips} ใบ
                                    </div>
                                </div>
                                <div style="text-align: right;">
                                    <span class="badge badge-success" style="font-size: 0.68rem; padding: 2px 7px;">ตรวจสอบแล้ว</span>
                                </div>
                            </div>

                            <div class="monthly-period-item" style="cursor: default;">
                                <div>
                                    <div style="display: flex; align-items: center; gap: 6px;">
                                        <span class="period-dot" style="background: #0284c7;"></span>
                                        <strong style="color: var(--text-main);">Google Drive สำรองข้อมูล</strong>
                                    </div>
                                    <div class="text-xs text-muted" style="margin-left: 13px;">
                                        ซิงค์สำเร็จ ${driveSyncedCount} รายการ
                                    </div>
                                </div>
                                <div style="text-align: right;">
                                    <span class="badge badge-info" style="font-size: 0.68rem; padding: 2px 7px;">Drive ✓</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div style="margin-top: 0.5rem; border-top: 1px solid var(--border-color); padding-top: 0.65rem;">
                        <button type="button" class="btn btn-sm btn-outline-secondary btn-quick-filter-all" style="width: 100%; font-size: 0.78rem; justify-content: center; font-weight: 600; padding: 4px 8px;">
                            <i data-lucide="layers" style="width: 13px; height: 13px;"></i> แสดงทุกรายการในตาราง
                        </button>
                    </div>
                </div>
            `;

            // Bind Quick Filter by Month
            statsContainer.querySelectorAll(".btn-quick-filter-month").forEach(btn => {
                btn.addEventListener("click", () => {
                    const m = btn.getAttribute("data-month");
                    this.historyMonthFilter = m;
                    this.historyPeriodFilter = "all";
                    const selectM = document.getElementById("payroll-history-month-filter");
                    if (selectM) selectM.value = m;
                    const selectP = document.getElementById("payroll-history-period-filter");
                    if (selectP) selectP.value = "all";
                    this.renderPayrollHistoryTable(allRecords);
                    const tableEl = document.getElementById("payroll-history-table-container");
                    if (tableEl) tableEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
                });
            });

            // Bind Quick Filter on Period Items inside cards
            statsContainer.querySelectorAll(".monthly-period-item[data-month]").forEach(item => {
                item.addEventListener("click", () => {
                    const m = item.getAttribute("data-month");
                    const p = item.getAttribute("data-period");
                    if (!m || !p) return;
                    this.historyMonthFilter = m;
                    this.historyPeriodFilter = p;
                    const selectM = document.getElementById("payroll-history-month-filter");
                    if (selectM) selectM.value = m;
                    const selectP = document.getElementById("payroll-history-period-filter");
                    if (selectP) selectP.value = p;
                    this.renderPayrollHistoryTable(allRecords);
                    const tableEl = document.getElementById("payroll-history-table-container");
                    if (tableEl) tableEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
                });
            });

            // Bind Show All Records button
            const btnAll = statsContainer.querySelector(".btn-quick-filter-all");
            if (btnAll) {
                btnAll.addEventListener("click", () => {
                    this.historyMonthFilter = "all";
                    this.historyPeriodFilter = "all";
                    this.historyStaffFilter = "all";
                    const selectM = document.getElementById("payroll-history-month-filter");
                    if (selectM) selectM.value = "all";
                    const selectP = document.getElementById("payroll-history-period-filter");
                    if (selectP) selectP.value = "all";
                    const selectS = document.getElementById("payroll-history-staff-filter");
                    if (selectS) selectS.value = "all";
                    this.renderPayrollHistoryTable(allRecords);
                    const tableEl = document.getElementById("payroll-history-table-container");
                    if (tableEl) tableEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
                });
            }
        }

        // 3. Populate Filter Dropdowns
        this.populatePayrollHistoryFilters(allRecords);

        // 4. Render History Table
        this.renderPayrollHistoryTable(allRecords);

        if (window.lucide) window.lucide.createIcons();
    }

    populatePayrollHistoryFilters(allRecords) {
        const monthSelect = document.getElementById("payroll-history-month-filter");
        if (monthSelect) {
            const currentVal = this.historyMonthFilter || "all";
            const now = new Date();
            const curYear = now.getFullYear();
            const curMonth = now.getMonth();

            const monthSet = new Set();
            for (let i = 0; i <= 12; i++) {
                const d = new Date(curYear, curMonth - i, 1);
                monthSet.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
            }
            allRecords.forEach(r => monthSet.add(r.monthKey));

            const sortedMonths = Array.from(monthSet).sort().reverse();
            let optHtml = `<option value="all">ทุกเดือน (แสดงทั้งหมด)</option>`;
            sortedMonths.forEach(m => {
                optHtml += `<option value="${m}" ${m === currentVal ? 'selected' : ''}>${this.formatMonthKeyToThai(m)}</option>`;
            });
            monthSelect.innerHTML = optHtml;
            monthSelect.value = currentVal;
        }

        const staffSelect = document.getElementById("payroll-history-staff-filter");
        if (staffSelect) {
            const currentStaffVal = this.historyStaffFilter || "all";
            const staffList = this.store.getStaffList();
            let optHtml = `<option value="all">พนักงานทุกคน</option>`;
            staffList.forEach(s => {
                optHtml += `<option value="${s.id}" ${s.id === currentStaffVal ? 'selected' : ''}>${s.fullName} (${s.nickname || '-'})</option>`;
            });
            staffSelect.innerHTML = optHtml;
            staffSelect.value = currentStaffVal;
        }
    }

    renderPayrollHistoryTable(allRecords) {
        if (!allRecords) {
            allRecords = this.getAllPayrollRecords();
        }

        const container = document.getElementById("payroll-history-table-container");
        if (!container) return;

        // Apply filters
        let filtered = allRecords.filter(r => {
            if (this.historyMonthFilter !== "all" && r.monthKey !== this.historyMonthFilter) {
                return false;
            }
            if (this.historyPeriodFilter !== "all" && r.period !== this.historyPeriodFilter) {
                return false;
            }
            if (this.historyStaffFilter !== "all" && r.staffId !== this.historyStaffFilter) {
                return false;
            }
            return true;
        });

        const totalFiltered = filtered.reduce((sum, r) => sum + r.netAmount, 0);

        const countBadge = document.getElementById("payroll-history-record-count");
        if (countBadge) {
            countBadge.innerHTML = `พบ <span class="text-primary">${filtered.length}</span> รายการ | ยอดรวม <span class="text-success">฿${totalFiltered.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span>`;
        }

        if (filtered.length === 0) {
            container.innerHTML = `
                <div class="card p-5 text-center" style="background: var(--bg-surface); border: none;">
                    <div style="opacity: 0.35; margin-bottom: 0.5rem;">
                        <i data-lucide="receipt" style="width: 44px; height: 44px; margin: 0 auto;"></i>
                    </div>
                    <div class="text-muted" style="font-size: 0.92rem; font-weight: 500;">
                        ${this.historyMonthFilter !== 'all' || this.historyPeriodFilter !== 'all' || this.historyStaffFilter !== 'all' ? 'ไม่พบรายการจ่ายค่าจ้างตามเงื่อนไขที่เลือก' : 'ยังไม่มีประวัติการจ่ายค่าจ้างที่บันทึกในระบบ'}
                    </div>
                    <p class="text-xs text-muted mt-1">สามารถตัดรอบและบันทึกการชำระได้ที่หน้า <a href="javascript:void(0)" class="text-primary hover:underline link-to-roster">ตารางงานพนักงาน</a></p>
                </div>
            `;
            const linkRoster = container.querySelector(".link-to-roster");
            if (linkRoster) {
                linkRoster.addEventListener("click", () => {
                    const btn = document.querySelector('.settings-nav-btn[data-settings-tab="panel-roster"]');
                    if (btn) btn.click();
                });
            }
            if (window.lucide) window.lucide.createIcons();
            return;
        }

        const avatarColors = [
            "#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", 
            "#ec4899", "#06b6d4", "#6366f1", "#14b8a6", "#f97316"
        ];

        let tableHtml = `
            <table class="staff-compact-table" style="width: 100%;">
                <thead>
                    <tr>
                        <th>วันที่จ่าย</th>
                        <th>เดือน / รอบงวด</th>
                        <th>พนักงาน</th>
                        <th>บัญชีรับเงิน</th>
                        <th>ยอดจ่ายสุทธิ</th>
                        <th style="text-align: center;">หลักฐาน</th>
                        <th>หมายเหตุ</th>
                        <th style="text-align: right; min-width: 130px;">จัดการ</th>
                    </tr>
                </thead>
                <tbody>
        `;

        filtered.forEach(record => {
            const staff = record.staff;
            const initials = (staff.nickname || staff.fullName || "ST").substring(0, 2);
            let charCodeSum = 0;
            for (let i = 0; i < (staff.fullName || "").length; i++) {
                charCodeSum += staff.fullName.charCodeAt(i);
            }
            const avatarBg = avatarColors[charCodeSum % avatarColors.length];
            const hasSlip = !!record.slipImage;

            tableHtml += `
                <tr>
                    <td>
                        <div class="staff-datetime-box">
                            <i data-lucide="calendar" style="width: 13px; height: 13px; color: var(--text-muted); flex-shrink: 0;"></i>
                            <span>${this.formatThaiDateTime(record.paidAt)}</span>
                        </div>
                    </td>
                    <td>
                        <div style="display: flex; flex-direction: column; gap: 4px; align-items: flex-start;">
                            <span class="staff-month-pill">
                                <i data-lucide="calendar-check" style="width: 13px; height: 13px; color: var(--primary);"></i>
                                ${this.formatMonthKeyToThai(record.monthKey, true)}
                            </span>
                            <span class="staff-period-pill">
                                ${this.getPeriodLabel(record.period)}
                            </span>
                        </div>
                    </td>
                    <td>
                        <div style="display: flex; align-items: center; gap: 0.75rem;">
                            <div class="staff-avatar-sm" style="width: 32px; height: 32px; font-size: 0.8rem; background-color: ${avatarBg};">
                                ${initials}
                            </div>
                            <div>
                                <div style="font-weight: 700; color: var(--text-main); font-size: 0.88rem; line-height: 1.25;">
                                    ${staff.fullName}
                                </div>
                                <div style="display: flex; align-items: center; gap: 5px; margin-top: 3px;">
                                    <span class="staff-nickname-chip">ชื่อเล่น: ${staff.nickname || '-'}</span>
                                    ${staff.position ? `<span class="pos-badge pos-${staff.position.toLowerCase().replace(/\s+/g, '-')}" style="font-size: 0.65rem; padding: 1px 6px;">${staff.position}</span>` : ''}
                                </div>
                            </div>
                        </div>
                    </td>
                    <td>
                        <div class="staff-bank-box">
                            <div class="bank-name">
                                <i data-lucide="landmark" style="width: 13px; height: 13px; color: var(--primary); opacity: 0.75;"></i>
                                <span>${staff.bankName || '-'}</span>
                            </div>
                            <div class="bank-acc">${staff.bankAccount || '-'}</div>
                            ${staff.promptPay ? `<div class="text-xs" style="color: #0284c7; font-weight: 600;">PromptPay: ${staff.promptPay}</div>` : ''}
                            ${staff.qrCodeImage ? `<div class="text-xs" style="color: #059669; font-weight: 600;">✓ แนบรูป QR รับเงินแล้ว</div>` : ''}
                        </div>
                    </td>
                    <td>
                        <span class="payout-net-pill">
                            ฿${record.netAmount.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                        </span>
                    </td>
                    <td style="text-align: center;">
                        ${hasSlip ? `
                            <button type="button" class="payout-slip-badge btn-view-slip-record" data-staff="${record.staffId}" data-month="${record.monthKey}" data-period="${record.period}" title="คลิกดูสลิปโอนเงิน">
                                <i data-lucide="image" style="width: 12px; height: 12px;"></i> สลิปโอนเงิน
                            </button>
                        ` : `
                            <span class="payout-paid-badge">
                                <i data-lucide="check" style="width: 12px; height: 12px; color: #10b981;"></i> ชำระแล้ว
                            </span>
                        `}
                        ${record.driveSynced ? `
                            <div class="mt-1">
                                <span class="drive-sync-badge" title="อัปโหลดลง Google Drive สำเร็จ">
                                    <i data-lucide="cloud" style="width: 10px; height: 10px;"></i> Drive ✓
                                </span>
                            </div>
                        ` : ''}
                    </td>
                    <td>
                        <div class="staff-record-note-box" title="${record.note || '-'}">
                            ${record.note || '-'}
                        </div>
                    </td>
                    <td style="text-align: right;">
                        <div style="display: flex; gap: 5px; justify-content: flex-end; align-items: center;">
                            ${hasSlip ? `
                                <button type="button" class="btn btn-outline-primary btn-sm btn-view-slip-record" data-staff="${record.staffId}" data-month="${record.monthKey}" data-period="${record.period}" title="ดูสลิปโอนเงิน" style="padding: 4px 8px; font-size: 0.75rem; border-radius: 6px;">
                                    <i data-lucide="eye" style="width: 13px; height: 13px;"></i> สลิป
                                </button>
                            ` : ''}

                            <button type="button" class="btn btn-secondary btn-sm btn-print-payslip-record" data-staff="${record.staffId}" data-month="${record.monthKey}" data-period="${record.period}" title="พิมพ์สลิปเงินเดือน" style="padding: 4px 8px; font-size: 0.75rem; border-radius: 6px;">
                                <i data-lucide="printer" style="width: 13px; height: 13px;"></i> พิมพ์
                            </button>

                            <button type="button" class="btn btn-outline-danger btn-sm btn-delete-payment-record" data-staff="${record.staffId}" data-month="${record.monthKey}" data-period="${record.period}" data-name="${staff.fullName}" title="ยกเลิกการบันทึกการจ่ายนี้" style="padding: 4px 8px; border-radius: 6px;">
                                <i data-lucide="trash-2" style="width: 13px; height: 13px;"></i>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        });

        tableHtml += `
                </tbody>
            </table>
        `;

        container.innerHTML = tableHtml;

        // Bind events
        container.querySelectorAll(".btn-view-slip-record").forEach(btn => {
            btn.addEventListener("click", () => {
                const sId = btn.getAttribute("data-staff");
                const mKey = btn.getAttribute("data-month");
                const period = btn.getAttribute("data-period");
                this.openPreviewSlipModal(sId, mKey, period);
            });
        });

        container.querySelectorAll(".btn-print-payslip-record").forEach(btn => {
            btn.addEventListener("click", () => {
                const sId = btn.getAttribute("data-staff");
                const mKey = btn.getAttribute("data-month");
                const period = btn.getAttribute("data-period");
                this.printPayslip(sId, mKey, period);
            });
        });

        container.querySelectorAll(".btn-delete-payment-record").forEach(btn => {
            btn.addEventListener("click", () => {
                const sId = btn.getAttribute("data-staff");
                const mKey = btn.getAttribute("data-month");
                const period = btn.getAttribute("data-period");
                const staffName = btn.getAttribute("data-name") || "พนักงาน";
                const pLabel = this.getPeriodLabel(period);
                if (confirm(`คุณต้องการยกเลิกการบันทึกการชำระเงินของ "${staffName}" งวด ${pLabel} (${mKey}) หรือไม่?`)) {
                    this.store.deletePayrollPayment(mKey, period, sId);
                    const cleanPeriod = String(period || "1-15").replace(/[^a-zA-Z0-9_-]/g, "_");
                    const uniqueId = `PAY_${mKey}_${cleanPeriod}_${sId}`;
                    if (typeof this.store.deleteAccountingEntry === "function") {
                        this.store.deleteAccountingEntry(uniqueId);
                    }
                    const accApp = window.accountingLedgerApp || window.accountingLedger;
                    if (accApp) {
                        if (typeof accApp.renderStats === "function") accApp.renderStats();
                        if (typeof accApp.renderHistoryTable === "function") accApp.renderHistoryTable();
                    }
                    const googleSync = window.posGoogleSync || window.googlePOSSync;
                    if (googleSync && typeof googleSync.isConfigured === "function" && googleSync.isConfigured() && typeof googleSync.deleteAccountingEntry === "function") {
                        googleSync.deleteAccountingEntry(uniqueId, {
                            uniqueId: uniqueId,
                            id: uniqueId,
                            staffId: sId,
                            isPayroll: true
                        }).catch(() => {});
                    }
                    this.renderPayrollHistory();
                    if (window.staffRosterManager) window.staffRosterManager.render();
                    if (window.showToast) window.showToast("ยกเลิกรายการชำระเงินเรียบร้อยแล้ว", "info");
                }
            });
        });

        if (window.lucide) window.lucide.createIcons();
    }

    openPreviewSlipModal(staffId, monthKey, period) {
        const staff = this.store.getStaff(staffId) || { fullName: "พนักงาน", nickname: "" };
        const modal = document.getElementById("modal-preview-payroll-slip");
        if (!modal) return;
        modal.setAttribute("data-staff-id", staffId);

        const payments = this.store.getPayrollPayments(monthKey, period);
        const payment = payments[staffId];
        if (!payment || !payment.slipImage) {
            alert("ไม่พบข้อมูลรูปภาพสลิปของพนักงานคนนี้");
            return;
        }

        const nameEl = document.getElementById("preview-slip-staff-name");
        const subEl = document.getElementById("preview-slip-subtitle");
        const dateEl = document.getElementById("preview-slip-date");
        const noteEl = document.getElementById("preview-slip-note");
        const imgEl = document.getElementById("img-full-slip-preview");
        const statusBadge = document.getElementById("preview-slip-status-badge");

        if (nameEl) nameEl.textContent = `${staff.fullName} (${staff.nickname || '-'})`;
        const periodLabel = this.getPeriodLabel(period);
        if (subEl) subEl.textContent = `พนักงาน: ${staff.fullName} | รอบ: ${periodLabel} (${this.formatMonthKeyToThai(monthKey)})`;
        if (dateEl) dateEl.textContent = payment.paidAt ? this.formatThaiDateTime(payment.paidAt) : "-";
        if (noteEl) noteEl.textContent = payment.note || "-";
        if (imgEl) imgEl.src = payment.slipImage;
        if (statusBadge) {
            statusBadge.textContent = payment.driveSynced ? "ชำระแล้ว (Drive ✓)" : "ชำระแล้ว";
        }

        const btnDelete = document.getElementById("btn-delete-payroll-slip");
        if (btnDelete) {
            btnDelete.onclick = () => {
                if (confirm(`ต้องการลบหลักฐานสลิปโอนเงินของ ${staff.fullName} หรือไม่?`)) {
                    this.store.deletePayrollPayment(monthKey, period, staffId);
                    this.closeModal("modal-preview-payroll-slip");
                    this.renderPayrollHistory();
                    if (window.staffRosterManager) window.staffRosterManager.render();
                    if (window.showToast) {
                        window.showToast("ลบสลิปโอนเงินเรียบร้อยแล้ว", "info");
                    }
                }
            };
        }

        modal.classList.remove("hidden");
        if (window.lucide) window.lucide.createIcons();
    }

    calculatePayrollForStaff(staff, activeRoster, monthKey, period) {
        if (window.staffRosterManager && typeof window.staffRosterManager.calculateStaffSummaryForPeriod === "function") {
            const monthInfo = window.staffRosterManager.getMonthInfo(monthKey);
            const summary = window.staffRosterManager.calculateStaffSummaryForPeriod(staff, activeRoster, monthInfo, period);
            return {
                workHours: summary.workHours,
                otHours: summary.otHours,
                otPay: summary.otPay,
                specialAllowance: summary.totalAllowances,
                woDays: summary.woDays,
                woDeduction: summary.woDeduction,
                basePay: summary.basePay,
                netPay: summary.netPay,
                periodLabel: summary.periodLabel
            };
        }
        const [yearStr, monthStr] = monthKey.split("-");
        const daysInMonth = new Date(parseInt(yearStr), parseInt(monthStr), 0).getDate();

        let startDay = 1;
        let endDay = daysInMonth;

        if (period === "1-15") {
            startDay = 1;
            endDay = 15;
        } else if (period === "16-end") {
            startDay = 16;
            endDay = daysInMonth;
        }

        const periodDays = endDay - startDay + 1;
        const staffCells = (activeRoster.cells && activeRoster.cells[staff.id]) || {};
        const staffOtMeta = activeRoster.otMeta || {};

        let workHours = 0;
        let otHours = 0;
        let otPay = 0;
        let woDays = 0;

        for (let d = startDay; d <= endDay; d++) {
            const val = staffCells[d] || "";
            const cellKey = `${staff.id}_${d}`;
            const otData = staffOtMeta[cellKey];

            if (val === "M" || val === "PM") {
                workHours += 10;
            } else if (val === "P") {
                workHours += 9;
            } else if (!isNaN(val) && parseFloat(val) > 0) {
                const totalH = parseFloat(val);
                if (totalH > 10) {
                    workHours += 10;
                    const otH = totalH - 10;
                    otHours += otH;
                    const mult = (otData && otData.multiplier) ? otData.multiplier : 1.2;
                    const hourlyRate = staff.position === "Part-time" ? staff.hourlyWage : (staff.monthlySalary / 30 / 8);
                    otPay += otH * hourlyRate * mult;
                } else {
                    workHours += totalH;
                }
            } else if (val === "OT") {
                const otH = (otData && otData.hours) ? otData.hours : 2;
                const mult = (otData && otData.multiplier) ? otData.multiplier : 1.2;
                otHours += otH;
                const hourlyRate = staff.position === "Part-time" ? staff.hourlyWage : (staff.monthlySalary / 30 / 8);
                otPay += otH * hourlyRate * mult;
            } else if (val === "w/o") {
                woDays += 1;
            }
        }

        const isPartTime = staff.position === "Part-time";
        const specialAllowance = period === "full" ? (staff.specialAllowance || 0) : (staff.specialAllowance || 0) / 2;

        let basePay = 0;
        let woDeduction = 0;
        let netPay = 0;

        if (isPartTime) {
            basePay = workHours * (staff.hourlyWage || 50);
            netPay = basePay + otPay + specialAllowance;
        } else {
            const fullMonthSalary = (staff.monthlySalary || 0) + (staff.positionAllowance || 0);
            basePay = period === "full" ? fullMonthSalary : fullMonthSalary / 2;
            const dailyRate = (staff.monthlySalary || 0) / 30;
            woDeduction = woDays * dailyRate;
            netPay = Math.max(0, basePay + otPay + specialAllowance - woDeduction);
        }

        return {
            workHours,
            otHours,
            otPay,
            specialAllowance,
            woDays,
            woDeduction,
            basePay,
            netPay,
            periodLabel: period === "1-15" ? "งวดวันที่ 1 - 15" : (period === "16-end" ? `งวดวันที่ 16 - ${daysInMonth}` : "ทั้งเดือน")
        };
    }

    openPayoutQRModal(staffId, monthKey, period, overrideNetAmount = null) {
        const staff = this.store.getStaff(staffId);
        if (!staff) return;

        const roster = this.store.getRoster(monthKey);
        const activeRoster = roster.cells ? roster : ((roster.actual && roster.actual.finalized) ? roster.actual : (roster.master || roster));
        const payData = this.calculatePayrollForStaff(staff, activeRoster, monthKey, period);
        if (overrideNetAmount !== null && overrideNetAmount !== undefined && !isNaN(parseFloat(overrideNetAmount)) && parseFloat(overrideNetAmount) > 0) {
            payData.netPay = parseFloat(overrideNetAmount);
        }

        const modal = document.getElementById("modal-staff-payout-qr");
        if (!modal) return;
        modal.setAttribute("data-staff-id", staffId);
        modal.setAttribute("data-net-amount", payData.netPay);
        modal.setAttribute("data-month-key", monthKey);
        modal.setAttribute("data-period", period);

        document.getElementById("payout-staff-name").textContent = staff.fullName;
        document.getElementById("payout-staff-nickname").textContent = `ชื่อเล่น: ${staff.nickname || '-'}`;
        document.getElementById("payout-staff-position").textContent = staff.position;
        document.getElementById("payout-period-label").textContent = `รอบการจ่าย: ${payData.periodLabel} (${monthKey})`;
        document.getElementById("payout-net-amount").textContent = `฿${payData.netPay.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

        // Bank verification display
        const bankNameEl = document.getElementById("payout-bank-name");
        const bankAccEl = document.getElementById("payout-bank-account");
        const bankAccNameEl = document.getElementById("payout-bank-accname");
        const bankMatchBadge = document.getElementById("payout-bank-match-badge");

        if (bankNameEl) bankNameEl.textContent = staff.bankName || "ไม่ได้ระบุ";
        if (bankAccEl) bankAccEl.textContent = staff.bankAccount || "ไม่ได้ระบุ";
        if (bankAccNameEl) bankAccNameEl.textContent = staff.bankAccountName || staff.fullName;

        // Check if bank account holder name matches staff name
        const cleanStaffName = (staff.fullName || "").replace(/\s+/g, "");
        const cleanAccName = (staff.bankAccountName || staff.fullName || "").replace(/\s+/g, "");
        const isMatched = cleanStaffName === cleanAccName || cleanStaffName.includes(cleanAccName) || cleanAccName.includes(cleanStaffName);

        if (bankMatchBadge) {
            if (isMatched) {
                bankMatchBadge.className = "badge badge-success";
                bankMatchBadge.innerHTML = '<i data-lucide="check-circle"></i> ชื่อบัญชีตรงกับชื่อพนักงาน (ตรวจสอบแล้ว)';
            } else {
                bankMatchBadge.className = "badge badge-warning";
                bankMatchBadge.innerHTML = '<i data-lucide="alert-triangle"></i> ชื่อบัญชีต่างจากชื่อพนักงาน (โปรดตรวจสอบ)';
            }
        }

        // Generate PromptPay / Bank QR Code matching the employee's configured settings
        const qrContainer = document.getElementById("payout-qr-code-canvas");
        const qrTypeBadge = document.getElementById("payout-qr-type-badge");
        const qrTargetDisplay = document.getElementById("payout-qr-target-display");
        const qrSourceSelector = document.getElementById("payout-qr-source-selector");
        const btnToggleInlineEdit = document.getElementById("btn-toggle-payout-qr-inline-edit");
        const inlineEditBox = document.getElementById("payout-qr-inline-edit-box");
        const inlinePromptPayInput = document.getElementById("payout-inline-promptpay-input");
        const btnSaveInlinePromptPay = document.getElementById("btn-save-payout-inline-promptpay");
        const inlineQrFileInput = document.getElementById("payout-inline-qr-file");
        const btnClearInlineQrFile = document.getElementById("btn-clear-payout-inline-qr-file");

        if (inlineEditBox) inlineEditBox.classList.add("hidden");

        // Build candidate QR sources in strict Settings Priority Order:
        // 1. Uploaded Bank QR Image (staff.qrCodeImage)
        // 2. Dedicated PromptPay ID (staff.promptPay)
        // 3. Bank Account / PromptPay setting (staff.bankAccount)
        // 4. Staff Phone (staff.phone)
        // 5. Staff National ID (staff.idCard)
        const buildSources = (st) => {
            const list = [];
            if (st.qrCodeImage) {
                list.push({
                    key: "qr_image",
                    label: "รูป QR ธนาคารที่แนบไว้",
                    value: st.qrCodeImage,
                    isImage: true
                });
            }
            const cleanDigits = (v) => String(v || "").replace(/[^0-9]/g, "");
            if (st.promptPay && cleanDigits(st.promptPay).length >= 9) {
                list.push({
                    key: "promptpay",
                    label: `PromptPay: ${st.promptPay}`,
                    value: st.promptPay,
                    isImage: false
                });
            }
            if (st.bankAccount && cleanDigits(st.bankAccount).length >= 9) {
                if (!list.some(item => !item.isImage && cleanDigits(item.value) === cleanDigits(st.bankAccount))) {
                    list.push({
                        key: "bank_account",
                        label: `เลขบัญชี/PromptPay: ${st.bankAccount}`,
                        value: st.bankAccount,
                        isImage: false
                    });
                }
            }
            if (st.phone && cleanDigits(st.phone).length >= 9) {
                if (!list.some(item => !item.isImage && cleanDigits(item.value) === cleanDigits(st.phone))) {
                    list.push({
                        key: "phone",
                        label: `เบอร์โทร: ${st.phone}`,
                        value: st.phone,
                        isImage: false
                    });
                }
            }
            if (st.idCard && cleanDigits(st.idCard).length === 13) {
                if (!list.some(item => !item.isImage && cleanDigits(item.value) === cleanDigits(st.idCard))) {
                    list.push({
                        key: "idcard",
                        label: `บัตร ปชช.: ${st.idCard}`,
                        value: st.idCard,
                        isImage: false
                    });
                }
            }
            return list;
        };

        let sources = buildSources(staff);
        let activeSourceKey = staff.preferredQrSource && sources.some(s => s.key === staff.preferredQrSource)
            ? staff.preferredQrSource
            : (sources[0] ? sources[0].key : "");

        const renderActiveQr = () => {
            const latestStaff = this.store.getStaff(staffId) || staff;
            sources = buildSources(latestStaff);
            if (!sources.some(s => s.key === activeSourceKey)) {
                activeSourceKey = sources[0] ? sources[0].key : "";
            }
            const activeSource = sources.find(s => s.key === activeSourceKey) || sources[0] || null;

            if (bankNameEl) bankNameEl.textContent = latestStaff.bankName || "ไม่ได้ระบุ";
            if (bankAccEl) bankAccEl.textContent = latestStaff.bankAccount || latestStaff.promptPay || "ไม่ได้ระบุ";
            if (bankAccNameEl) bankAccNameEl.textContent = latestStaff.bankAccountName || latestStaff.fullName;

            if (inlinePromptPayInput) {
                inlinePromptPayInput.value = latestStaff.promptPay || latestStaff.bankAccount || latestStaff.phone || "";
            }
            if (btnClearInlineQrFile) {
                btnClearInlineQrFile.classList.toggle("hidden", !latestStaff.qrCodeImage);
            }

            // Render Source Selector Pills if more than 1 source exists
            if (qrSourceSelector) {
                if (sources.length > 1) {
                    qrSourceSelector.innerHTML = sources.map(src => {
                        const isActive = src.key === (activeSource ? activeSource.key : "");
                        return `<button type="button" class="btn btn-xs ${isActive ? 'btn-primary' : 'btn-outline-secondary'} payout-qr-src-btn" data-src-key="${src.key}" style="font-size: 0.7rem; padding: 2px 7px; border-radius: 999px;">${src.label}</button>`;
                    }).join("");
                    qrSourceSelector.querySelectorAll(".payout-qr-src-btn").forEach(btn => {
                        btn.onclick = () => {
                            activeSourceKey = btn.getAttribute("data-src-key");
                            latestStaff.preferredQrSource = activeSourceKey;
                            this.store.saveStaff(latestStaff);
                            renderActiveQr();
                        };
                    });
                } else {
                    qrSourceSelector.innerHTML = "";
                }
            }

            if (!qrContainer) return;
            qrContainer.innerHTML = "";

            if (!activeSource) {
                qrContainer.innerHTML = `<div class="p-3 text-danger text-xs">ยังไม่ได้ระบุเลขบัญชีหรือเบอร์พร้อมเพย์ในตั้งค่าพนักงาน<br>กรุณากดปุ่มตั้งค่าด้านล่างเพื่อระบุเลขพร้อมเพย์หรือแนบรูป QR</div>`;
                if (qrTypeBadge) qrTypeBadge.textContent = "ยังไม่ได้ตั้งค่า QR";
                if (qrTargetDisplay) qrTargetDisplay.textContent = "";
                return;
            }

            if (activeSource.isImage) {
                qrContainer.innerHTML = `<img src="${activeSource.value}" alt="Employee Bank QR" style="max-width: 210px; max-height: 240px; object-fit: contain; border-radius: 6px; display: block; margin: 0 auto;">`;
                if (qrTypeBadge) {
                    qrTypeBadge.className = "badge badge-success";
                    qrTypeBadge.textContent = "รูป QR Code รับเงินของพนักงาน";
                }
                if (qrTargetDisplay) {
                    qrTargetDisplay.textContent = `${latestStaff.bankName || ''} • ${latestStaff.bankAccountName || latestStaff.fullName}`;
                }
                return;
            }

            try {
                if (window.PromptPayQR && window.qrcode) {
                    const targetInfo = window.PromptPayQR.resolveTargetInfo
                        ? window.PromptPayQR.resolveTargetInfo(activeSource.value)
                        : { typeLabel: "PromptPay QR Code", subTag: "01" };
                    const payload = window.PromptPayQR.generatePayload(activeSource.value, payData.netPay);
                    const qr = window.qrcode(0, 'M');
                    qr.addData(payload);
                    qr.make();
                    qrContainer.innerHTML = qr.createImgTag(5);

                    if (qrTypeBadge) {
                        qrTypeBadge.className = targetInfo.subTag === "04" ? "badge badge-info" : "badge badge-primary";
                        qrTypeBadge.textContent = `QR สแกนจ่าย (${targetInfo.typeLabel})`;
                    }
                    if (qrTargetDisplay) {
                        const cleanVal = String(activeSource.value || "").replace(/[^0-9]/g, "");
                        qrTargetDisplay.innerHTML = `
                            <div style="display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: center;">
                                <span>รหัสปลายทางใน QR: <strong style="color: #0284c7;">${activeSource.value}</strong></span>
                                <button type="button" id="btn-copy-payout-qr-target" class="btn btn-outline-secondary btn-xs" style="font-size: 0.68rem; padding: 1px 6px; border-radius: 4px;" title="คัดลอกเลขบัญชี/พร้อมเพย์">
                                    📋 คัดลอกเลข
                                </button>
                            </div>` +
                            (targetInfo.subTag === "04" && !latestStaff.promptPay
                                ? `<div style="font-size: 0.7rem; color: #b45309; background: #fffbeb; border: 1px solid #fde68a; border-radius: 6px; padding: 4px 8px; margin-top: 6px; line-height: 1.35;">
                                    ⚠️ <strong>หมายเหตุธนาคาร:</strong> เลข <strong>${activeSource.value}</strong> เป็นเลขบัญชีธนาคาร หากแอปธนาคารสแกนข้ามธนาคารไม่ได้ กดปุ่ม <strong>"📋 คัดลอกเลข"</strong> เพื่อโอนผ่านเลขบัญชี หรือกดตั้งค่าด้านล่างเพื่อใส่เบอร์พร้อมเพย์/แนบรูป QR รับเงินของพนักงาน
                                   </div>`
                                : "");
                        const btnCopyTarget = document.getElementById("btn-copy-payout-qr-target");
                        if (btnCopyTarget) {
                            btnCopyTarget.onclick = () => {
                                navigator.clipboard.writeText(cleanVal || activeSource.value);
                                if (window.showToast) window.showToast(`📋 คัดลอกเลข ${cleanVal || activeSource.value} เรียบร้อยแล้ว`, "success");
                            };
                        }
                    }
                } else {
                    qrContainer.innerHTML = `<div class="p-3 text-muted">ระบบสร้าง QR Code พร้อมสแกน</div>`;
                }
            } catch (err) {
                console.error("QR Code Error:", err);
                qrContainer.innerHTML = `<div class="p-3 text-danger">ไม่สามารถสร้าง QR Code ได้: ${err.message}</div>`;
            }
        };

        if (btnToggleInlineEdit && inlineEditBox) {
            btnToggleInlineEdit.onclick = () => {
                inlineEditBox.classList.toggle("hidden");
                if (!inlineEditBox.classList.contains("hidden") && inlinePromptPayInput) {
                    inlinePromptPayInput.focus();
                }
            };
        }

        if (btnSaveInlinePromptPay && inlinePromptPayInput) {
            btnSaveInlinePromptPay.onclick = () => {
                const newVal = inlinePromptPayInput.value.trim();
                if (!newVal) {
                    alert("กรุณากรอกเบอร์พร้อมเพย์ หรือ เลขบัญชีที่ต้องการใช้สร้าง QR Code");
                    return;
                }
                const latestStaff = this.store.getStaff(staffId) || staff;
                latestStaff.promptPay = newVal;
                if (!latestStaff.bankAccount) latestStaff.bankAccount = newVal;
                latestStaff.preferredQrSource = "promptpay";
                this.store.saveStaff(latestStaff);
                activeSourceKey = "promptpay";
                renderActiveQr();
                this.render();
                if (window.staffRosterManager) window.staffRosterManager.render();
                if (window.showToast) window.showToast(`อัปเดตรหัส QR สแกนจ่ายของ "${latestStaff.fullName}" เป็น ${newVal} เรียบร้อยแล้ว ✅`, "success");
            };
        }

        if (inlineQrFileInput) {
            inlineQrFileInput.value = "";
            inlineQrFileInput.onchange = (e) => {
                const file = e.target.files && e.target.files[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = (ev) => {
                    const latestStaff = this.store.getStaff(staffId) || staff;
                    latestStaff.qrCodeImage = ev.target.result;
                    latestStaff.preferredQrSource = "qr_image";
                    this.store.saveStaff(latestStaff);
                    activeSourceKey = "qr_image";
                    renderActiveQr();
                    this.render();
                    if (window.staffRosterManager) window.staffRosterManager.render();
                    if (window.showToast) window.showToast(`บันทึกรูป QR รับเงินของ "${latestStaff.fullName}" เรียบร้อยแล้ว ✅`, "success");
                };
                reader.readAsDataURL(file);
            };
        }

        if (btnClearInlineQrFile) {
            btnClearInlineQrFile.onclick = () => {
                const latestStaff = this.store.getStaff(staffId) || staff;
                latestStaff.qrCodeImage = "";
                if (latestStaff.preferredQrSource === "qr_image") latestStaff.preferredQrSource = "";
                this.store.saveStaff(latestStaff);
                activeSourceKey = "";
                renderActiveQr();
                if (window.showToast) window.showToast("ลบรูป QR ที่แนบไว้แล้ว", "info");
            };
        }

        renderActiveQr();

        if (window.lucide) window.lucide.createIcons();
        modal.classList.remove("hidden");
    }

    printPayslip(staffId, monthKey, period, overrideNetAmount = null) {
        const staff = this.store.getStaff(staffId);
        if (!staff) return;

        const roster = this.store.getRoster(monthKey);
        const activeRoster = roster.cells ? roster : ((roster.actual && roster.actual.finalized) ? roster.actual : (roster.master || roster));
        const payData = this.calculatePayrollForStaff(staff, activeRoster, monthKey, period);
        if (overrideNetAmount !== null && overrideNetAmount !== undefined && !isNaN(parseFloat(overrideNetAmount)) && parseFloat(overrideNetAmount) > 0) {
            payData.netPay = parseFloat(overrideNetAmount);
        }

        const printWindow = window.open("", "_blank", "width=800,height=700");
        if (!printWindow) {
            alert("กรุณาอนุญาต Pop-up เพื่อเปิดหน้าพิมพ์สลิปเงินเดือน");
            return;
        }

        const payslipHtml = `
            <!DOCTYPE html>
            <html lang="th">
            <head>
                <meta charset="UTF-8">
                <title>สลิปเงินเดือน - ${staff.fullName}</title>
                <style>
                    body {
                        font-family: 'Prompt', 'Segoe UI', Tahoma, sans-serif;
                        color: #000;
                        margin: 0;
                        padding: 20px;
                        font-size: 12px;
                    }
                    .slip-container {
                        max-width: 650px;
                        margin: 0 auto;
                        border: 2px solid #1e293b;
                        padding: 20px;
                        border-radius: 6px;
                    }
                    .slip-header {
                        text-align: center;
                        border-bottom: 2px solid #1e293b;
                        padding-bottom: 12px;
                        margin-bottom: 15px;
                    }
                    .slip-title {
                        font-size: 18px;
                        font-weight: bold;
                    }
                    .info-table, .calc-table {
                        width: 100%;
                        border-collapse: collapse;
                        margin-bottom: 15px;
                    }
                    .info-table td {
                        padding: 4px 6px;
                    }
                    .calc-table th, .calc-table td {
                        border: 1px solid #cbd5e1;
                        padding: 6px 10px;
                    }
                    .calc-table th {
                        background-color: #f1f5f9;
                    }
                    .total-row {
                        font-size: 14px;
                        font-weight: bold;
                        background-color: #f8fafc;
                    }
                </style>
            </head>
            <body>
                <div class="slip-container">
                    <div class="slip-header">
                        <div class="slip-title">ใบจ่ายเงินเดือน / PAY SLIP</div>
                        <div>Nimbus Coffee & Chill</div>
                        <div style="margin-top: 4px; font-size: 11px; color: #475569;">รอบการจ่าย: ${payData.periodLabel} (${monthKey})</div>
                    </div>

                    <table class="info-table">
                        <tr>
                            <td><strong>ชื่อพนักงาน:</strong> ${staff.fullName} (${staff.nickname || '-'})</td>
                            <td><strong>ตำแหน่ง:</strong> ${staff.position}</td>
                        </tr>
                        <tr>
                            <td><strong>เลขบัตรประชาชน:</strong> ${staff.idCard || '-'}</td>
                            <td><strong>ธนาคาร:</strong> ${staff.bankName} (${staff.bankAccount})</td>
                        </tr>
                    </table>

                    <table class="calc-table">
                        <thead>
                            <tr>
                                <th>รายการรับ (Earnings)</th>
                                <th style="text-align: right;">จำนวนเงิน</th>
                                <th>รายการหัก (Deductions)</th>
                                <th style="text-align: right;">จำนวนเงิน</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr>
                                <td>เงินเดือน / ค่าจ้างฐาน (${payData.workHours} ชม.)</td>
                                <td style="text-align: right;">฿${payData.basePay.toLocaleString(undefined, {minimumFractionDigits:2})}</td>
                                <td>วันลาไม่รับค่าจ้าง (w/o ${payData.woDays} วัน)</td>
                                <td style="text-align: right; color: red;">${payData.woDeduction > 0 ? `฿${payData.woDeduction.toLocaleString(undefined, {minimumFractionDigits:2})}` : '-'}</td>
                            </tr>
                            <tr>
                                <td>ค่าทำงานล่วงเวลา OT (${payData.otHours} ชม.)</td>
                                <td style="text-align: right;">฿${payData.otPay.toLocaleString(undefined, {minimumFractionDigits:2})}</td>
                                <td>-</td>
                                <td style="text-align: right;">-</td>
                            </tr>
                            <tr>
                                <td>ค่าจ้างพิเศษประจำเดือน</td>
                                <td style="text-align: right;">฿${payData.specialAllowance.toLocaleString(undefined, {minimumFractionDigits:2})}</td>
                                <td>-</td>
                                <td style="text-align: right;">-</td>
                            </tr>
                            <tr class="total-row">
                                <td>รวมรายรับ</td>
                                <td style="text-align: right; color: green;">฿${(payData.basePay + payData.otPay + payData.specialAllowance).toLocaleString(undefined, {minimumFractionDigits:2})}</td>
                                <td>รวมรายหัก</td>
                                <td style="text-align: right; color: red;">฿${payData.woDeduction.toLocaleString(undefined, {minimumFractionDigits:2})}</td>
                            </tr>
                            <tr class="total-row" style="background: #e2e8f0;">
                                <td colspan="2" style="font-size: 15px;">ยอดสุทธิที่ได้รับ (Net Payout)</td>
                                <td colspan="2" style="text-align: right; font-size: 16px; color: #166534;">฿${payData.netPay.toLocaleString(undefined, {minimumFractionDigits:2})}</td>
                            </tr>
                        </tbody>
                    </table>

                    <div style="display: flex; justify-content: space-between; margin-top: 35px; text-align: center;">
                        <div style="width: 200px;">
                            <div>..................................................</div>
                            <div style="margin-top: 4px;">ผู้รับเงิน</div>
                        </div>
                        <div style="width: 200px;">
                            <div>..................................................</div>
                            <div style="margin-top: 4px;">ผู้อนุมัติจ่าย</div>
                        </div>
                    </div>
                </div>

                <script>
                    window.onload = function() {
                        window.print();
                    };
                </script>
            </body>
            </html>
        `;

        printWindow.document.open();
        printWindow.document.write(payslipHtml);
        printWindow.document.close();
    }

    closeModal(modalId) {
        const modal = document.getElementById(modalId);
        if (modal) modal.classList.add("hidden");
    }
}

// Global Staff Manager Instance
window.staffManager = new StaffManager();
