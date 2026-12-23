/* ==========================================================================
   SMART POS - STAFF ROSTER & SCHEDULE MANAGEMENT MODULE (js/roster.js)
   ========================================================================== */

class StaffRosterManager {
    constructor() {
        this.store = window.posStore;
        this.currentMonthKey = this.getCurrentMonthKey(); // Default to Current Real Month (YYYY-MM)
        this.currentSummaryPeriod = "1-15"; // '1-15' | '16-end' | 'full'
        this.currentSlipBase64 = "";
        this.selectedCellForOT = null;
        this.selectedBrush = null; // { symbol: "M", color: "#...", textColor: "#...", label: "..." }
        this.selectedColor = "";

        // Multi-cell batch shift edit mode
        this.isBatchEditMode = false;
        this.selectedBatchCells = []; // Array of { staffId, day, cellElement }
        this.batchSelectedSymbol = null;

        this.thaiMonths = [
            "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
            "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"
        ];

        this.dayNamesEn = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
        this.dayNamesTh = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
    }

    getCurrentMonthKey() {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, "0");
        return `${y}-${m}`;
    }

    populateMonthSelect() {
        const monthSelect = document.getElementById("roster-month-select");
        if (!monthSelect) return;

        const now = new Date();
        const currentYear = now.getFullYear();
        const currentMonthIdx = now.getMonth();
        const curKey = this.getCurrentMonthKey();

        let optionsHtml = "";
        for (let i = -12; i <= 36; i++) {
            const d = new Date(currentYear, currentMonthIdx + i, 1);
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, "0");
            const key = `${y}-${m}`;
            const thaiYear = y + 543;
            const thaiMonth = this.thaiMonths[d.getMonth()];
            const isTodayMonth = (key === curKey);
            const isSelected = (key === this.currentMonthKey);
            const label = `${thaiMonth} ${thaiYear}${isTodayMonth ? ' (เดือนปัจจุบัน)' : ''}`;
            optionsHtml += `<option value="${key}" ${isSelected ? 'selected' : ''}>${label}</option>`;
        }

        // Ensure current month key is in the dropdown if outside the loop
        if (this.currentMonthKey && !optionsHtml.includes(`value="${this.currentMonthKey}"`)) {
            const [yStr, mStr] = this.currentMonthKey.split("-");
            const y = parseInt(yStr, 10);
            const m = parseInt(mStr, 10);
            const thaiYear = y + 543;
            const thaiMonth = this.thaiMonths[m - 1] || "";
            const label = `${thaiMonth} ${thaiYear}`;
            optionsHtml += `<option value="${this.currentMonthKey}" selected>${label}</option>`;
        }

        monthSelect.innerHTML = optionsHtml;
        monthSelect.value = this.currentMonthKey;
    }

    get symbolLegends() {
        return this.store.getRosterSymbols();
    }

    getSymbols() {
        return this.store.getRosterSymbols();
    }

    init() {
        if (!this.currentMonthKey) {
            this.currentMonthKey = this.getCurrentMonthKey();
        }
        this.populateMonthSelect();
        this.bindEvents();
    }

    bindEvents() {
        const monthSelect = document.getElementById("roster-month-select");
        if (monthSelect) {
            monthSelect.onchange = (e) => {
                this.currentMonthKey = e.target.value;
                this.render();
            };
        }

        const btnPrint = document.getElementById("btn-roster-print");
        if (btnPrint) {
            btnPrint.addEventListener("click", () => {
                this.printRoster();
            });
        }

        const btnPdfTemplate = document.getElementById("btn-roster-pdf-template");
        if (btnPdfTemplate) {
            btnPdfTemplate.addEventListener("click", () => {
                this.openPdfTemplateModal();
            });
        }

        const btnDownloadPdf = document.getElementById("btn-roster-download-pdf");
        if (btnDownloadPdf) {
            btnDownloadPdf.addEventListener("click", () => {
                this.downloadRosterPdf();
            });
        }

        const btnSyncDrive = document.getElementById("btn-roster-sync-drive");
        if (btnSyncDrive) {
            btnSyncDrive.addEventListener("click", () => {
                this.uploadRosterToGoogleDrive();
            });
        }

        const btnPullDrive = document.getElementById("btn-roster-pull-drive");
        if (btnPullDrive) {
            btnPullDrive.addEventListener("click", () => {
                this.pullRosterFromGoogleDrive();
            });
        }

        this.initPdfTemplateModalEvents();

        const btnAddHoliday = document.getElementById("btn-roster-add-holiday");
        if (btnAddHoliday) {
            btnAddHoliday.addEventListener("click", () => {
                this.openAddHolidayModal();
            });
        }

        const btnConfigSymbols = document.getElementById("btn-roster-config-symbols");
        if (btnConfigSymbols) {
            btnConfigSymbols.onclick = () => {
                this.openSymbolSettingsModal();
            };
        }

        const btnLoadPreset = document.getElementById("btn-load-roster-preset");
        if (btnLoadPreset) {
            btnLoadPreset.onclick = () => {
                const presetSelect = document.getElementById("roster-preset-select");
                if (presetSelect) {
                    this.loadPresetIntoModal(presetSelect.value);
                }
            };
        }

        const btnAddCustomSymbol = document.getElementById("btn-add-custom-symbol");
        if (btnAddCustomSymbol) {
            btnAddCustomSymbol.onclick = () => {
                this.addNewSymbolRowToModal();
            };
        }

        const btnSaveSymbols = document.getElementById("btn-save-roster-symbols");
        if (btnSaveSymbols) {
            btnSaveSymbols.onclick = () => {
                this.saveSymbolSettingsFromModal();
            };
        }

        const btnResetSymbols = document.getElementById("btn-reset-roster-symbols");
        if (btnResetSymbols) {
            btnResetSymbols.onclick = () => {
                this.resetSymbolsToDefaultInModal();
            };
        }

        const btnBatchEdit = document.getElementById("btn-roster-batch-edit");
        if (btnBatchEdit) {
            btnBatchEdit.onclick = () => {
                this.toggleBatchEditMode();
            };
        }

        const btnBatchClose = document.getElementById("btn-batch-popup-close");
        if (btnBatchClose) {
            btnBatchClose.onclick = () => {
                this.exitBatchEditMode();
            };
        }

        const btnBatchCancel = document.getElementById("btn-batch-popup-cancel");
        if (btnBatchCancel) {
            btnBatchCancel.onclick = () => {
                this.exitBatchEditMode();
            };
        }

        const btnBatchSave = document.getElementById("btn-batch-popup-save");
        if (btnBatchSave) {
            btnBatchSave.onclick = () => {
                this.saveBatchShiftSelection();
            };
        }

        window.addEventListener("scroll", () => {
            if (this.isBatchEditMode && this.selectedBatchCells.length > 0) {
                const last = this.selectedBatchCells[this.selectedBatchCells.length - 1];
                if (last && last.cellElement) {
                    this.updateBatchPopupPosition(last.cellElement);
                }
            }
        }, { passive: true });

        window.addEventListener("resize", () => {
            if (this.isBatchEditMode && this.selectedBatchCells.length > 0) {
                const last = this.selectedBatchCells[this.selectedBatchCells.length - 1];
                if (last && last.cellElement) {
                    this.updateBatchPopupPosition(last.cellElement);
                }
            }
        }, { passive: true });

        const btnAutoGen = document.getElementById("btn-roster-auto-gen");
        if (btnAutoGen) {
            btnAutoGen.addEventListener("click", () => {
                const monthInfo = this.getMonthInfo(this.currentMonthKey);
                const monthLabelEl = document.getElementById("auto-gen-modal-month-label");
                if (monthLabelEl) {
                    monthLabelEl.textContent = `ประจำเดือน ${monthInfo.thaiMonthName} ${monthInfo.year + 543}`;
                }
                const modal = document.getElementById("modal-roster-auto-generate");
                if (modal) modal.classList.remove("hidden");
            });
        }

        const btnConfirmAutoGen = document.getElementById("btn-confirm-auto-generate");
        if (btnConfirmAutoGen) {
            btnConfirmAutoGen.addEventListener("click", () => {
                const modeRadio = document.querySelector('input[name="auto-gen-mode"]:checked');
                const mode = modeRadio ? modeRadio.value : "fix_off_only";
                this.autoGenerateRoster(this.currentMonthKey, mode);
                const modal = document.getElementById("modal-roster-auto-generate");
                if (modal) modal.classList.add("hidden");
                if (window.showToast) {
                    const msg = mode === "fix_off_only" 
                        ? "⚡ แก้ไขและคืนค่าเฉพาะวันหยุดประจำสัปดาห์ (off) เรียบร้อยแล้ว" 
                        : "⚡ สร้างตารางงานใหม่ทั้งหมดประจำเดือนเรียบร้อยแล้ว";
                    window.showToast(msg, "success");
                }
            });
        }

        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape") {
                if (this.isBatchEditMode) {
                    this.exitBatchEditMode();
                } else if (this.selectedBrush) {
                    this.selectedBrush = null;
                    this.selectedColor = "";
                    this.renderBrushPalette();
                    this.updateTableCursor();
                }
            }
        });
    }

    autoGenerateRoster(monthKey, mode = "fix_off_only", shouldRender = true) {
        const monthInfo = this.getMonthInfo(monthKey);
        const staffList = this.store.getStaffList();
        const roster = this.store.getRoster(monthKey);

        if (!roster.cells) roster.cells = {};
        if (!roster.cellColors) roster.cellColors = {};
        if (!roster.otMeta) roster.otMeta = {};

        // Auto summarize public holidays for remarks
        const holidaysInMonth = monthInfo.days.filter(d => d.isHoliday);
        const hasCorruptedHolidayNote = roster.publicHolidayNote && (roster.publicHolidayNote.includes("à¸") || roster.publicHolidayNote.includes("Ã"));
        if (holidaysInMonth.length > 0 && (!roster.publicHolidayNote || hasCorruptedHolidayNote)) {
            roster.publicHolidayNote = holidaysInMonth
                .map(h => `${h.dayNumber}/${monthInfo.month}/${monthInfo.thaiYearShort} ${h.holidayName}`)
                .join(", ");
        }

        staffList.forEach(staff => {
            if (!roster.cells[staff.id]) {
                roster.cells[staff.id] = {};
            }

            const weeklyOff = staff.weeklyOffDay || "MON";
            const pos = (staff.position || "Full-time").toLowerCase();
            const defaultShift = pos.includes("part-time") ? "P" : "M";

            monthInfo.days.forEach(d => {
                const cellKey = `${staff.id}_${d.dayNumber}`;

                // Check contract validity & resignation status
                if (staff.contractStartDate && d.dateStr < staff.contractStartDate) {
                    roster.cells[staff.id][d.dayNumber] = "";
                    return;
                }
                if (staff.contractEndDate && d.dateStr > staff.contractEndDate) {
                    roster.cells[staff.id][d.dayNumber] = "";
                    return;
                }
                if (staff.status === "resigned" && staff.lastDay && d.dateStr > staff.lastDay) {
                    roster.cells[staff.id][d.dayNumber] = "";
                    return;
                }

                if (mode === "fix_off_only") {
                    // Only restore/fix 'off' on the staff's designated weekly off day; preserve all other days!
                    if (d.dayOfWeekName === weeklyOff) {
                        roster.cells[staff.id][d.dayNumber] = "off";
                        delete roster.cellColors[cellKey];
                        delete roster.otMeta[cellKey];
                    }
                } else {
                    // Overwrite all mode: full rebuild from scratch
                    if (d.dayOfWeekName === weeklyOff) {
                        roster.cells[staff.id][d.dayNumber] = "off";
                    } else {
                        roster.cells[staff.id][d.dayNumber] = defaultShift;
                    }
                    delete roster.cellColors[cellKey];
                    delete roster.otMeta[cellKey];
                }
            });
        });

        roster.savedAt = new Date().toISOString();
        this.store.save();
        if (shouldRender) {
            this.render();
        }
    }

    getMonthInfo(monthKey) {
        const [yearStr, monthStr] = monthKey.split("-");
        const year = parseInt(yearStr, 10);
        const month = parseInt(monthStr, 10);

        const daysInMonth = new Date(year, month, 0).getDate();
        const days = [];
        const holidays = this.store.getHolidays(year);

        for (let d = 1; d <= daysInMonth; d++) {
            const dateObj = new Date(year, month - 1, d);
            const dayOfWeek = dateObj.getDay();
            const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            const isHoliday = !!holidays[dateStr];
            const holidayName = holidays[dateStr] || "";

            days.push({
                dayNumber: d,
                dateStr: dateStr,
                dayOfWeekName: this.dayNamesEn[dayOfWeek],
                dayOfWeekTh: this.dayNamesTh[dayOfWeek],
                isSunday: dayOfWeek === 0,
                isSaturday: dayOfWeek === 6,
                isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
                isHoliday: isHoliday,
                holidayName: holidayName
            });
        }

        const thaiYearFull = year + 543;
        const thaiYearShort = (year + 543) % 100;
        const thaiMonthName = this.thaiMonths[month - 1];
        const monthLabel = `${thaiMonthName}-${thaiYearShort}`;
        const monthLabelFull = `${thaiMonthName} ${thaiYearFull}`;

        return {
            year,
            month,
            daysInMonth,
            days,
            monthLabel,
            monthLabelFull,
            thaiMonthName,
            thaiYearFull,
            thaiYearShort
        };
    }

    render() {
        if (!this.currentMonthKey) {
            this.currentMonthKey = this.getCurrentMonthKey();
        }
        const monthSelect = document.getElementById("roster-month-select");
        if (monthSelect) {
            if (monthSelect.children.length === 0 || !monthSelect.querySelector(`option[value="${this.currentMonthKey}"]`)) {
                this.populateMonthSelect();
            } else {
                monthSelect.value = this.currentMonthKey;
            }
        }

        const monthInfo = this.getMonthInfo(this.currentMonthKey);
        const staffList = this.store.getStaffList();
        const activeRoster = this.store.getRoster(this.currentMonthKey);

        // If the month's roster has no cells at all, automatically generate from staff profiles!
        const hasAnyCells = Object.keys(activeRoster.cells || {}).length > 0;
        if (!hasAnyCells && staffList.length > 0) {
            this.autoGenerateRoster(this.currentMonthKey, "overwrite_all", false);
        }

        // Auto-fill any staff member who does not have cells yet in this month
        let neededAutoFill = false;
        staffList.forEach(staff => {
            if (!activeRoster.cells[staff.id] || Object.keys(activeRoster.cells[staff.id]).length === 0) {
                activeRoster.cells[staff.id] = {};
                const weeklyOff = staff.weeklyOffDay || "MON";
                const pos = (staff.position || "Full-time").toLowerCase();
                const defaultShift = pos.includes("part-time") ? "P" : "M";

                monthInfo.days.forEach(d => {
                    if (staff.contractStartDate && d.dateStr < staff.contractStartDate) {
                        activeRoster.cells[staff.id][d.dayNumber] = "";
                        return;
                    }
                    if (staff.contractEndDate && d.dateStr > staff.contractEndDate) {
                        activeRoster.cells[staff.id][d.dayNumber] = "";
                        return;
                    }
                    if (staff.status === "resigned" && staff.lastDay && d.dateStr > staff.lastDay) {
                        activeRoster.cells[staff.id][d.dayNumber] = "";
                        return;
                    }

                    if (d.dayOfWeekName === weeklyOff) {
                        activeRoster.cells[staff.id][d.dayNumber] = "off";
                    } else {
                        activeRoster.cells[staff.id][d.dayNumber] = defaultShift;
                    }
                });
                neededAutoFill = true;
            }
        });
        if (neededAutoFill) {
            this.store.save();
        }

        const headerMonthLabel = document.getElementById("roster-header-month-label");
        if (headerMonthLabel) {
            headerMonthLabel.textContent = `${monthInfo.thaiMonthName} ${monthInfo.thaiYearFull}`;
        }

        const typeIndicator = document.getElementById("roster-active-type-name");
        if (typeIndicator) {
            typeIndicator.innerHTML = '<i data-lucide="calendar" style="width:13px;height:13px;display:inline;vertical-align:-2px;"></i> ตารางงานประจำเดือน';
        }

        const tableContainer = document.getElementById("roster-table-container");
        if (!tableContainer) return;

        let tableHtml = `
            <table class="roster-grid-table">
                <thead>
                    <tr>
                        <th rowspan="2" class="col-month-label">
                            <div class="month-name-text">${monthInfo.thaiMonthName}</div>
                            <div class="month-year-text">${monthInfo.thaiYearFull}</div>
                        </th>
                        <th class="col-nickname">Nick<br>Name</th>
                        <th class="col-position">Position</th>
                        ${monthInfo.days.map(d => {
                            const isRedHeader = d.isSunday || d.isHoliday;
                            const headerClass = isRedHeader ? 'col-day-header red-header' : 'col-day-header';
                            return `<th class="${headerClass}" title="${d.holidayName || ''}">${d.dayOfWeekName}</th>`;
                        }).join('')}
                    </tr>
                    <tr>
                        <th class="sub-th-blank"></th>
                        <th class="sub-th-blank"></th>
                        ${monthInfo.days.map(d => {
                            const isRedHeader = d.isSunday || d.isHoliday;
                            const headerClass = isRedHeader ? 'col-day-header red-header' : 'col-day-header';
                            return `<th class="${headerClass}">${d.dayNumber}</th>`;
                        }).join('')}
                    </tr>
                </thead>
                <tbody>
        `;

        staffList.forEach((staff, staffIdx) => {
            const staffCells = (activeRoster.cells && activeRoster.cells[staff.id]) || {};
            tableHtml += `
                <tr data-staff-id="${staff.id}">
            `;

            if (staffIdx === 0) {
                tableHtml += `
                    <td class="col-month-side" rowspan="${staffList.length}" style="vertical-align: middle; font-weight: 700; text-align: center;">
                        <div class="month-name-text">${monthInfo.thaiMonthName}</div>
                        <div class="month-year-text">${monthInfo.thaiYearFull}</div>
                    </td>
                `;
            }

            tableHtml += `
                    <td class="col-nickname-cell font-semibold">${staff.nickname || staff.fullName}</td>
                    <td class="col-position-cell">
                        <span class="pos-badge pos-${(staff.position || 'full-time').toLowerCase().replace(/\s+/g, '-')}">
                            ${staff.position || 'Full-Time'}
                        </span>
                    </td>
            `;

            monthInfo.days.forEach(d => {
                const cellVal = staffCells[d.dayNumber] || "";
                const cellKey = `${staff.id}_${d.dayNumber}`;
                const customColor = (activeRoster.cellColors && activeRoster.cellColors[cellKey]) || "";
                const otMeta = (activeRoster.otMeta && activeRoster.otMeta[cellKey]) || null;
                let symDef = this.symbolLegends[cellVal] || this.symbolLegends[cellVal.toUpperCase()];
                if (!symDef && cellVal) {
                    const foundKey = Object.keys(this.symbolLegends).find(k => k.toLowerCase() === cellVal.toLowerCase());
                    if (foundKey) symDef = this.symbolLegends[foundKey];
                }

                let cellStyle = "";
                let cellClass = "roster-cell";

                if (customColor) {
                    cellStyle = `background-color: ${customColor};`;
                } else if (symDef) {
                    cellStyle = `background-color: ${symDef.bg}; color: ${symDef.color};`;
                }

                const isOffOrPh = (cellVal.toLowerCase() === "off" || cellVal.toUpperCase() === "PH" || symDef?.type === "off" || symDef?.leaveType === "PH");
                if (isOffOrPh) {
                    cellClass += " cell-highlight-red";
                }

                // Batch Selection Highlight Check
                const isBatchSelected = this.selectedBatchCells.some(c => c.staffId === staff.id && parseInt(c.day) === parseInt(d.dayNumber));
                const isLastBatchSelected = this.selectedBatchCells.length > 0 && 
                    this.selectedBatchCells[this.selectedBatchCells.length - 1].staffId === staff.id && 
                    parseInt(this.selectedBatchCells[this.selectedBatchCells.length - 1].day) === parseInt(d.dayNumber);

                if (isBatchSelected) cellClass += " batch-selected";
                if (isLastBatchSelected) cellClass += " batch-selected-last";

                // Auto Font-Scaling for Longer Symbols (W/O1, OFF, etc.) to keep columns strictly equal
                const len = cellVal.length;
                let lenClass = "";
                if (len === 3) lenClass = "cell-val-len-3";
                else if (len === 4) lenClass = "cell-val-len-4";
                else if (len >= 5) lenClass = "cell-val-len-5";

                if (lenClass) cellClass += " " + lenClass;

                tableHtml += `
                    <td class="${cellClass}" 
                        style="${cellStyle}" 
                        data-staff-id="${staff.id}" 
                        data-day="${d.dayNumber}" 
                        title="คลิกเพื่อแก้ไข หรือ ดับเบิ้ลคลิกเพื่อตั้งค่า">
                        <div class="cell-content-wrapper">
                            <span class="cell-val-text ${lenClass}">${cellVal}</span>
                        </div>
                    </td>
                `;
            });

            tableHtml += `</tr>`;
        });

        tableHtml += `
                </tbody>
            </table>
        `;

        tableContainer.innerHTML = tableHtml;

        this.renderRemarksAndHolidays(monthInfo, activeRoster);
        this.renderLegend();
        this.validateRosterRules(monthInfo, staffList, activeRoster);
        this.renderBrushPalette();
        this.bindCellInteraction(monthInfo);
        this.updateTableCursor();
        this.renderPayrollSummarySection(monthInfo, staffList, activeRoster);
    }

    renderRemarksAndHolidays(monthInfo, activeRoster) {
        const remarksBox = document.getElementById("roster-remarks-container");
        if (!remarksBox) return;

        const holidays = this.store.getHolidays(monthInfo.year);
        const holidaysInMonth = monthInfo.days.filter(d => d.isHoliday);

        remarksBox.innerHTML = `
            <div class="roster-bottom-card remarks-card">
                <div class="remarks-header">
                    <strong>Remarks / หมายเหตุ :</strong>
                    <input type="text" id="roster-remarks-input" class="form-control form-control-sm" 
                           value="${activeRoster.remarks || ''}">
                </div>
                <div class="holidays-list-header mt-2">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <strong class="text-danger">Public Holiday / วันหยุดนักขัตฤกษ์ :</strong>
                        <button id="btn-add-holiday-quick" class="btn btn-xs btn-outline-danger">
                            <i data-lucide="plus"></i> เพิ่มวันหยุด
                        </button>
                    </div>
                    <div class="holiday-tags-list mt-1">
                        ${holidaysInMonth.length > 0 ? holidaysInMonth.map(h => `
                            <span class="holiday-tag">
                                <strong>${h.dayNumber}/${monthInfo.month}/${monthInfo.thaiYearShort}</strong> ${h.holidayName}
                                <button class="btn-delete-holiday-tag" data-date="${h.dateStr}" title="ลบวันหยุด">&times;</button>
                            </span>
                        `).join('') : '<span class="text-muted text-sm">ไม่มีวันหยุดนักขัตฤกษ์ในเดือนนี้</span>'}
                    </div>
                </div>
            </div>
        `;

        const remarksInput = document.getElementById("roster-remarks-input");
        if (remarksInput) {
            remarksInput.addEventListener("change", (e) => {
                const roster = this.store.getRoster(this.currentMonthKey);
                roster.remarks = e.target.value;
                this.store.save();
            });
        }

        const btnAdd = document.getElementById("btn-add-holiday-quick");
        if (btnAdd) {
            btnAdd.addEventListener("click", () => this.openAddHolidayModal());
        }

        remarksBox.querySelectorAll(".btn-delete-holiday-tag").forEach(btn => {
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                const dateStr = btn.getAttribute("data-date");
                if (confirm(`ต้องการลบวันหยุดวันที่ ${dateStr} หรือไม่?`)) {
                    this.store.deleteHoliday(dateStr);
                    this.render();
                }
            });
        });

        if (window.lucide) window.lucide.createIcons();
    }

    renderLegend() {
        const legendBox = document.getElementById("roster-legend-container");
        if (!legendBox) return;

        legendBox.innerHTML = `
            <div class="roster-bottom-card legend-card">
                <div class="legend-grid">
                    ${Object.keys(this.symbolLegends).map(sym => {
                        const leg = this.symbolLegends[sym];
                        const cleanDesc = (leg.name || leg.label || "").replace(/\(.*?\)/g, "").trim();
                        return `
                            <div class="legend-item" title="คลิกเพื่อใช้สัญลักษณ์นี้ใส่ในเซลล์">
                                <span class="legend-badge" style="background-color: ${leg.bg}; color: ${leg.color};">${sym}</span>
                                <span class="legend-desc">: ${cleanDesc}</span>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        `;
    }

    renderBrushPalette() {
        const container = document.getElementById("roster-brush-chips");
        if (!container) return;

        const symbols = Object.keys(this.symbolLegends);
        let html = symbols.map(sym => {
            const leg = this.symbolLegends[sym];
            const isSelected = this.selectedBrush && this.selectedBrush.symbol === sym;
            return `
                <button type="button" 
                        class="color-palette-btn ${isSelected ? 'selected' : ''}" 
                        data-symbol="${sym}" 
                        data-color="${leg.bg}" 
                        style="background-color: ${leg.bg}; color: ${leg.color};" 
                        title="${sym}: ${leg.label}">
                    ${sym}
                </button>
            `;
        }).join('');

        const isEraserSelected = this.selectedBrush && this.selectedBrush.symbol === "CLEAR";
        html += `
            <button type="button" 
                    class="color-palette-btn color-palette-eraser ${isEraserSelected ? 'selected' : ''}" 
                    data-symbol="CLEAR" 
                    data-color="" 
                    style="background-color: #fee2e2; color: #dc2626; border: 1.5px dashed #ef4444;" 
                    title="ล้างค่า / ยางลบ (คลิกช่องเพื่อลบสัญลักษณ์)">
                ⌫
            </button>
        `;

        container.innerHTML = html;

        container.querySelectorAll(".color-palette-btn").forEach(btn => {
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                const sym = btn.getAttribute("data-symbol");
                if (this.selectedBrush && this.selectedBrush.symbol === sym) {
                    this.selectedBrush = null;
                    this.selectedColor = "";
                } else if (sym === "CLEAR") {
                    this.selectedBrush = { symbol: "CLEAR", color: "", label: "ล้างค่า" };
                    this.selectedColor = "";
                } else {
                    const leg = this.symbolLegends[sym];
                    this.selectedBrush = { symbol: sym, color: leg.bg, textColor: leg.color, label: leg.label };
                    this.selectedColor = leg.bg;
                }
                this.renderBrushPalette();
                this.updateTableCursor();
            });
        });
    }

    updateTableCursor() {
        const table = document.querySelector(".roster-grid-table");
        if (!table) return;
        if (this.selectedBrush) {
            table.classList.add("brush-active");
        } else {
            table.classList.remove("brush-active");
        }
    }

    bindCellInteraction(monthInfo) {
        const cells = document.querySelectorAll(".roster-cell");
        if (!this._globalMouseUpBound) {
            this._globalMouseUpBound = true;
            document.addEventListener("mouseup", () => {
                this.isRosterMouseDown = false;
            });
        }

        cells.forEach(cell => {
            const staffId = cell.getAttribute("data-staff-id");
            const day = cell.getAttribute("data-day");
            let longPressTimer = null;
            let isLongPressed = false;

            // Long Press detection (Hold 400ms to enter multi-select batch edit mode)
            cell.addEventListener("pointerdown", (e) => {
                if (e.button !== 0) return;
                isLongPressed = false;
                longPressTimer = setTimeout(() => {
                    isLongPressed = true;
                    this.enterBatchEditMode(staffId, day, cell);
                }, 400);
            });

            const clearLongPress = () => {
                if (longPressTimer) {
                    clearTimeout(longPressTimer);
                    longPressTimer = null;
                }
            };

            cell.addEventListener("pointerup", clearLongPress);
            cell.addEventListener("pointercancel", clearLongPress);
            cell.addEventListener("pointermove", (e) => {
                if (Math.abs(e.movementX || 0) > 4 || Math.abs(e.movementY || 0) > 4) {
                    clearLongPress();
                }
            });

            cell.addEventListener("mousedown", (e) => {
                if (e.button !== 0) return;
                if (this.selectedBrush) {
                    this.isRosterMouseDown = true;
                    if (this.selectedBrush.symbol === "CLEAR") {
                        this.applyCellValue(staffId, day, "");
                    } else {
                        this.applyCellValue(staffId, day, this.selectedBrush.symbol);
                    }
                }
            });

            cell.addEventListener("mouseenter", () => {
                if (this.isRosterMouseDown && this.selectedBrush) {
                    if (this.selectedBrush.symbol === "CLEAR") {
                        this.applyCellValue(staffId, day, "");
                    } else {
                        this.applyCellValue(staffId, day, this.selectedBrush.symbol);
                    }
                }
            });

            cell.addEventListener("click", (e) => {
                if (isLongPressed) {
                    isLongPressed = false;
                    return;
                }
                if (this.selectedBrush) return;
                if (this.isBatchEditMode) {
                    this.toggleCellBatchSelection(staffId, day, cell);
                    return;
                }
                this.openCellEditModal(staffId, day, cell, monthInfo);
            });

            cell.addEventListener("dblclick", (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!this.isBatchEditMode) {
                    this.openOTConfigModal(staffId, day, monthInfo);
                }
            });
        });
    }

    // =========================================================================
    // MULTI-CELL BATCH SHIFT EDITING METHODS (Floating Pop-up UI)
    // =========================================================================
    toggleBatchEditMode() {
        if (this.isBatchEditMode) {
            this.exitBatchEditMode();
        } else {
            this.isBatchEditMode = true;
            this.selectedBrush = null;
            this.selectedColor = "";
            this.renderBrushPalette();
            this.updateTableCursor();
            const btn = document.getElementById("btn-roster-batch-edit");
            if (btn) {
                btn.classList.remove("btn-outline-info");
                btn.classList.add("btn-info", "active");
                btn.innerHTML = `<i data-lucide="check"></i> โหมดแก้กะ (คลิกเลือกช่อง)`;
                if (window.lucide) window.lucide.createIcons();
            }
            if (window.showToast) {
                window.showToast("💡 โหมดแก้กะ: คลิกเลือกช่องในตารางงานที่ต้องการแก้ไขพร้อมกัน", "info");
            }
        }
    }

    enterBatchEditMode(staffId, day, cellElement) {
        this.isBatchEditMode = true;
        this.selectedBrush = null;
        this.selectedColor = "";
        this.renderBrushPalette();
        this.updateTableCursor();
        const btn = document.getElementById("btn-roster-batch-edit");
        if (btn) {
            btn.classList.remove("btn-outline-info");
            btn.classList.add("btn-info", "active");
            btn.innerHTML = `<i data-lucide="check"></i> โหมดแก้กะ (คลิกเลือกช่อง)`;
            if (window.lucide) window.lucide.createIcons();
        }
        this.toggleCellBatchSelection(staffId, day, cellElement);
    }

    exitBatchEditMode() {
        this.isBatchEditMode = false;
        this.selectedBatchCells = [];
        this.batchSelectedSymbol = null;
        const popup = document.getElementById("roster-floating-batch-popup");
        if (popup) popup.classList.add("hidden");
        const btn = document.getElementById("btn-roster-batch-edit");
        if (btn) {
            btn.classList.remove("btn-info", "active");
            btn.classList.add("btn-outline-info");
            btn.innerHTML = `<i data-lucide="edit-3"></i> แก้กะ (เลือกหลายวัน)`;
            if (window.lucide) window.lucide.createIcons();
        }
        document.querySelectorAll(".roster-cell.batch-selected, .roster-cell.batch-selected-last").forEach(c => {
            c.classList.remove("batch-selected", "batch-selected-last");
        });
    }

    formatSelectedDatesText(days) {
        if (!days || days.length === 0) return "";
        const sorted = [...days].map(Number).sort((a, b) => a - b);
        const monthInfo = this.getMonthInfo(this.currentMonthKey);
        const isConsecutive = sorted.length > 1 && (sorted[sorted.length - 1] - sorted[0] === sorted.length - 1);
        if (sorted.length === 1) {
            return `วันที่ ${sorted[0]} ${monthInfo.thaiMonthName} ${monthInfo.year + 543}`;
        } else if (isConsecutive) {
            return `วันที่ ${sorted[0]} - ${sorted[sorted.length - 1]} ${monthInfo.thaiMonthName} ${monthInfo.year + 543}`;
        } else {
            return `วันที่ ${sorted.join(', ')} ${monthInfo.thaiMonthName} ${monthInfo.year + 543}`;
        }
    }

    toggleCellBatchSelection(staffId, day, cellElement) {
        const dNum = parseInt(day);
        if (!cellElement) {
            cellElement = document.querySelector(`.roster-cell[data-staff-id="${staffId}"][data-day="${dNum}"]`);
        }
        const idx = this.selectedBatchCells.findIndex(c => c.staffId === staffId && c.day === dNum);
        if (idx >= 0) {
            this.selectedBatchCells.splice(idx, 1);
            if (cellElement) cellElement.classList.remove("batch-selected", "batch-selected-last");
        } else {
            if (this.selectedBatchCells.length > 0 && this.selectedBatchCells[0].staffId !== staffId) {
                this.selectedBatchCells = [];
                document.querySelectorAll(".roster-cell.batch-selected, .roster-cell.batch-selected-last").forEach(c => {
                    c.classList.remove("batch-selected", "batch-selected-last");
                });
            }
            this.selectedBatchCells.push({ staffId, day: dNum, cellElement });
        }

        document.querySelectorAll(".roster-cell.batch-selected, .roster-cell.batch-selected-last").forEach(c => {
            c.classList.remove("batch-selected", "batch-selected-last");
        });

        this.selectedBatchCells.forEach((item, i) => {
            if (item.cellElement) {
                item.cellElement.classList.add("batch-selected");
                if (i === this.selectedBatchCells.length - 1) {
                    item.cellElement.classList.add("batch-selected-last");
                }
            }
        });

        if (this.selectedBatchCells.length === 0) {
            const popup = document.getElementById("roster-floating-batch-popup");
            if (popup) popup.classList.add("hidden");
            return;
        }

        const lastItem = this.selectedBatchCells[this.selectedBatchCells.length - 1];
        this.updateBatchPopup(lastItem);
    }

    updateBatchPopup(lastItem) {
        const popup = document.getElementById("roster-floating-batch-popup");
        if (!popup) return;

        const staff = this.store.getStaff(lastItem.staffId);
        const monthInfo = this.getMonthInfo(this.currentMonthKey);
        const staffNameEl = document.getElementById("batch-popup-staff-name");
        const dateRangeEl = document.getElementById("batch-popup-date-range");
        const countEl = document.getElementById("batch-selected-count");

        if (staffNameEl) {
            staffNameEl.textContent = staff ? `${staff.nickname || staff.fullName} (${staff.position || 'Full-time'})` : 'พนักงาน';
        }

        const days = this.selectedBatchCells.map(c => c.day);
        const dateText = this.formatSelectedDatesText(days);

        if (dateRangeEl) dateRangeEl.textContent = dateText;
        if (countEl) countEl.textContent = days.length;

        this.renderBatchPopupSymbols();
        if (lastItem.cellElement) {
            this.updateBatchPopupPosition(lastItem.cellElement);
        }
    }

    renderBatchPopupSymbols() {
        const container = document.getElementById("batch-popup-symbols-grid");
        if (!container) return;

        const symbols = this.store.getRosterSymbols();
        container.innerHTML = Object.keys(symbols).map(sym => {
            const def = symbols[sym];
            const isActive = this.batchSelectedSymbol === sym;
            return `
                <button type="button" 
                        class="btn-batch-symbol ${isActive ? 'active' : ''}" 
                        data-symbol="${sym}" 
                        style="background-color: ${def.bg}; color: ${def.color};">
                    ${sym}
                </button>
            `;
        }).join('');

        container.querySelectorAll(".btn-batch-symbol").forEach(btn => {
            btn.onclick = () => {
                container.querySelectorAll(".btn-batch-symbol").forEach(b => b.classList.remove("active"));
                btn.classList.add("active");
                this.batchSelectedSymbol = btn.getAttribute("data-symbol");
            };
        });
    }

    updateBatchPopupPosition(cellElement) {
        const popup = document.getElementById("roster-floating-batch-popup");
        if (!popup || !cellElement) return;

        popup.classList.remove("hidden");

        // Ensure popup is directly in document.body so it floats on the topmost layer without container clipping
        if (popup.parentElement !== document.body) {
            document.body.appendChild(popup);
        }

        const cellRect = cellElement.getBoundingClientRect();
        const popupWidth = popup.offsetWidth || 330;
        const popupHeight = popup.offsetHeight || 260;
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;

        // Center horizontally on cell, bounded within viewport
        let left = cellRect.left + (cellRect.width / 2) - (popupWidth / 2);
        const maxLeft = viewportWidth - popupWidth - 12;
        if (left < 12) left = 12;
        if (left > maxLeft) left = maxLeft;

        // Vertical calculation: default below cell, or flip above if space below is insufficient
        let top = cellRect.bottom + 8;
        const spaceBelow = viewportHeight - cellRect.bottom;
        const spaceAbove = cellRect.top;

        if (spaceBelow < popupHeight + 16 && spaceAbove > popupHeight + 16) {
            top = cellRect.top - popupHeight - 8;
        } else if (spaceBelow < popupHeight + 16 && spaceAbove > spaceBelow) {
            top = Math.max(12, cellRect.top - popupHeight - 8);
        }

        if (top + popupHeight > viewportHeight - 10) {
            top = Math.max(10, viewportHeight - popupHeight - 10);
        }
        if (top < 10) top = 10;

        popup.style.position = "fixed";
        popup.style.zIndex = "99999";
        popup.style.top = `${top}px`;
        popup.style.left = `${left}px`;
    }

    saveBatchShiftSelection() {
        if (!this.batchSelectedSymbol) {
            if (window.showToast) {
                window.showToast("กรุณาคลิกเลือกสัญลักษณ์กะงานที่ต้องการใส่ลงในช่อง", "warning");
            } else {
                alert("กรุณาเลือกสัญลักษณ์กะงานก่อนบันทึก");
            }
            return;
        }

        const sym = this.batchSelectedSymbol;
        const count = this.selectedBatchCells.length;

        this.selectedBatchCells.forEach(item => {
            this.applyCellValue(item.staffId, item.day, sym);
        });

        this.exitBatchEditMode();
        this.render();

        if (window.showToast) {
            window.showToast(`⚡ แก้กะเป็น '${sym}' สำเร็จ (${count} วัน)`, "success");
        }
    }

    openCellEditModal(staffId, day, cellElement, monthInfo) {
        const staff = this.store.getStaff(staffId);
        if (!staff) return;
        const currentVal = cellElement.querySelector(".cell-val-text").textContent.trim();

        const modal = document.getElementById("modal-roster-cell-edit");
        if (!modal) return;

        document.getElementById("modal-cell-staff-name").textContent = `${staff.nickname || staff.fullName} (${staff.position})`;
        document.getElementById("modal-cell-date").textContent = `วันที่ ${day} ${monthInfo.thaiMonthName} ${monthInfo.year + 543}`;
        
        const inputVal = document.getElementById("modal-cell-custom-input");
        if (inputVal) inputVal.value = currentVal;

        const symbolsContainer = document.getElementById("modal-cell-symbol-buttons");
        if (symbolsContainer) {
            symbolsContainer.innerHTML = Object.keys(this.symbolLegends).map(sym => {
                const leg = this.symbolLegends[sym];
                return `
                    <button class="btn btn-sm btn-symbol-choice ${currentVal === sym ? 'active' : ''}" 
                            data-symbol="${sym}" 
                            style="background-color: ${leg.bg}; color: ${leg.color}; border: 1px solid rgba(0,0,0,0.15); font-weight: 600;">
                        ${sym}
                    </button>
                `;
            }).join('');

            symbolsContainer.querySelectorAll(".btn-symbol-choice").forEach(btn => {
                btn.addEventListener("click", () => {
                    const sym = btn.getAttribute("data-symbol");
                    this.applyCellValue(staffId, day, sym);
                    this.closeModal("modal-roster-cell-edit");
                });
            });
        }

        const btnSaveCustom = document.getElementById("btn-modal-cell-save-custom");
        if (btnSaveCustom) {
            btnSaveCustom.onclick = () => {
                const val = inputVal.value.trim().toUpperCase();
                this.applyCellValue(staffId, day, val);
                this.closeModal("modal-roster-cell-edit");
            };
        }

        const btnClear = document.getElementById("btn-modal-cell-clear");
        if (btnClear) {
            btnClear.onclick = () => {
                this.applyCellValue(staffId, day, "");
                this.closeModal("modal-roster-cell-edit");
            };
        }

        const btnOpenOT = document.getElementById("btn-modal-cell-goto-ot");
        if (btnOpenOT) {
            btnOpenOT.onclick = () => {
                this.closeModal("modal-roster-cell-edit");
                this.openOTConfigModal(staffId, day, monthInfo);
            };
        }

        modal.classList.remove("hidden");
    }

    applyCellValue(staffId, day, value) {
        let otMeta = null;
        const symbols = this.store.getRosterSymbols();
        let symDef = symbols[value] || symbols[value?.toUpperCase()];
        if (!symDef && value) {
            const foundKey = Object.keys(symbols).find(k => k.toLowerCase() === value.toLowerCase());
            if (foundKey) symDef = symbols[foundKey];
        }

        if (symDef && (symDef.type === "ot" || symDef.payMode === "fixed")) {
            const isFixed = symDef.payMode === "fixed" || (symDef.amount > 0 && !symDef.multiplier);
            const hrs = parseFloat(symDef.hrs) || 2;
            otMeta = {
                hours: hrs,
                multiplier: isFixed ? `฿${symDef.amount}` : (parseFloat(symDef.multiplier) || 1.2),
                payMode: isFixed ? "fixed" : "rate",
                amount: parseFloat(symDef.amount) || 0,
                reasonType: isFixed ? "fixed_pay" : "custom_ot",
                reasonName: symDef.name || (isFixed ? `เหมาจ่าย ฿${symDef.amount}` : "ทำงานล่วงเวลา")
            };
        } else if (value === "OT" || (value && value.toUpperCase().startsWith("OT"))) {
            otMeta = {
                hours: 2,
                multiplier: 1.2,
                payMode: "rate",
                amount: 0,
                reasonType: "req_normal",
                reasonName: "นายจ้างร้องขอให้ทำงานล่วงเวลาในวันปกติ (x1.2)"
            };
        } else if (!isNaN(value) && parseFloat(value) > 10) {
            const totalHrs = parseFloat(value);
            const otHrs = totalHrs - 10;
            otMeta = {
                hours: otHrs,
                multiplier: 1.2,
                payMode: "rate",
                amount: 0,
                reasonType: "req_normal",
                reasonName: "นายจ้างร้องขอให้ทำงานล่วงเวลาในวันปกติ (x1.2)"
            };
        }
        this.store.setRosterCell(this.currentMonthKey, staffId, day, value, "", otMeta);
        this.checkLeaveRuleTempWarning(staffId, day, value);
        this.render();
    }

    checkLeaveRuleTempWarning(staffId, day, rawVal) {
        if (!rawVal || !this.store || !this.store.getLeaveRuleForCode) return;
        const val = String(rawVal).trim();
        const symbols = this.store.rosterSymbols || {};
        const symDef = symbols[val] || symbols[val.toUpperCase()] || symbols[val.toLowerCase()];
        const rule = this.store.getLeaveRuleForCode(val, symDef);
        if (!rule) return;

        const [yStr, mStr] = String(this.currentMonthKey || "").split("-");
        const y = parseInt(yStr, 10);
        const m = parseInt(mStr, 10) - 1;
        const dNum = parseInt(day, 10);
        if (isNaN(y) || isNaN(m) || isNaN(dNum)) return;

        const dt = new Date(y, m, dNum);
        const dayCodes = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
        const dayNamesTh = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัส", "ศุกร์", "เสาร์"];
        const dow = dt.getDay();
        const dayCode = dayCodes[dow];
        const staff = this.store.getStaff ? this.store.getStaff(staffId) : null;
        const staffName = staff ? (staff.nickname || staff.fullName) : staffId;

        const warnings = [];
        if (rule.allowedDays && rule.allowedDays[dayCode] === false) {
            warnings.push(`⚠️ ${staffName}: "${rule.code} (${rule.name})" ไม่ได้อนุญาตให้ใช้ในวัน${dayNamesTh[dow]} (ลงตารางให้ชั่วคราวแล้ว)`);
        }
        if (rule.minTenureDays > 0 && staff && staff.contractStartDate) {
            const hireDate = new Date(staff.contractStartDate);
            if (!isNaN(hireDate.getTime())) {
                const tenureDays = Math.floor((dt - hireDate) / (1000 * 60 * 60 * 24));
                if (tenureDays < rule.minTenureDays) {
                    warnings.push(`⚠️ ${staffName}: อายุงานยังไม่ครบ ${rule.minTenureDays} วัน สำหรับสิทธิ์ "${rule.code} (${rule.name})"`);
                }
            }
        }
        if (warnings.length > 0 && typeof window.showToast === "function") {
            window.showToast(warnings.join(" | "), "warning");
        }
    }

    openOTConfigModal(staffId, day, monthInfo) {
        const staff = this.store.getStaff(staffId);
        if (!staff) return;
        const roster = this.store.getRoster(this.currentMonthKey);
        const cellKey = `${staffId}_${day}`;
        const activeRoster = roster;
        const currentVal = (activeRoster.cells && activeRoster.cells[staffId] && activeRoster.cells[staffId][day]) || "OT";
        const currentOTMeta = (activeRoster.otMeta && activeRoster.otMeta[cellKey]) || {
            hours: 2,
            reasonType: "req_normal",
            multiplier: 1.2,
            note: ""
        };

        const modal = document.getElementById("modal-roster-ot-config");
        if (!modal) return;

        document.getElementById("modal-ot-staff-name").textContent = `${staff.nickname || staff.fullName} (${staff.position})`;
        document.getElementById("modal-ot-date").textContent = `วันที่ ${day} ${monthInfo.thaiMonthName} ${monthInfo.year + 543}`;

        const reasonSelect = document.getElementById("modal-ot-reason-select");
        const hoursInput = document.getElementById("modal-ot-hours");
        const multInput = document.getElementById("modal-ot-multiplier");
        const noteInput = document.getElementById("modal-ot-note");

        if (reasonSelect) reasonSelect.value = currentOTMeta.reasonType || "req_normal";
        if (hoursInput) hoursInput.value = currentOTMeta.hours || 2;
        if (multInput) multInput.value = currentOTMeta.multiplier || 1.2;
        if (noteInput) noteInput.value = currentOTMeta.note || "";

        if (reasonSelect) {
            reasonSelect.onchange = () => {
                const val = reasonSelect.value;
                if (val === "req_off_emp") {
                    multInput.value = 1.25;
                } else if (val === "req_normal") {
                    multInput.value = 1.2;
                } else if (val === "req_off_boss") {
                    multInput.value = 1.5;
                }
            };
        }

        const btnSave = document.getElementById("btn-modal-ot-save");
        if (btnSave) {
            btnSave.onclick = () => {
                const hours = parseFloat(hoursInput.value) || 0;
                const multiplier = parseFloat(multInput.value) || 1.0;
                const reasonType = reasonSelect.value;
                const reasonText = reasonSelect.options[reasonSelect.selectedIndex].text;
                const note = noteInput.value.trim();

                const newOTMeta = {
                    hours: hours,
                    multiplier: multiplier,
                    reasonType: reasonType,
                    reasonName: reasonText,
                    note: note
                };

                let cellValToSet = currentVal;
                if (!cellValToSet || cellValToSet === "off" || cellValToSet === "M") {
                    cellValToSet = hours > 0 ? (10 + hours).toString() : "OT";
                }

                this.store.setRosterCell(this.currentMonthKey, staffId, day, cellValToSet, null, newOTMeta);
                this.closeModal("modal-roster-ot-config");
                this.render();
            };
        }

        const btnRemove = document.getElementById("btn-modal-ot-remove");
        if (btnRemove) {
            btnRemove.onclick = () => {
                this.store.setRosterCell(this.currentMonthKey, staffId, day, "M", null, null);
                this.closeModal("modal-roster-ot-config");
                this.render();
            };
        }

        modal.classList.remove("hidden");
    }

    openAddHolidayModal() {
        const modal = document.getElementById("modal-roster-add-holiday");
        if (!modal) return;

        const dateInput = document.getElementById("modal-holiday-date");
        const nameInput = document.getElementById("modal-holiday-name");

        if (dateInput) dateInput.value = `${this.currentMonthKey}-01`;
        if (nameInput) nameInput.value = "";

        const btnSave = document.getElementById("btn-modal-holiday-save");
        if (btnSave) {
            btnSave.onclick = () => {
                const d = dateInput.value;
                const n = nameInput.value.trim();
                if (!d || !n) {
                    alert("กรุณาระบุวันที่และชื่อวันหยุดนักขัตฤกษ์");
                    return;
                }
                this.store.saveHoliday(d, n);
                this.closeModal("modal-roster-add-holiday");
                this.render();
            };
        }

        modal.classList.remove("hidden");
    }

    closeModal(modalId) {
        const modal = document.getElementById(modalId);
        if (modal) modal.classList.add("hidden");
    }

    validateRosterRules(monthInfo, staffList, activeRoster) {
        const warnings = [];
        const leaveUsageSummary = {};
        const symbols = this.store.getRosterSymbols() || {};

        staffList.forEach(staff => {
            const cells = (activeRoster.cells && activeRoster.cells[staff.id]) || {};
            const staffName = staff.nickname || staff.fullName;
            leaveUsageSummary[staff.id] = { CO: 0, S: 0, PH: 0, V: 0, wo: 0, sConsecutiveDays: 0 };

            for (let startDay = 1; startDay <= monthInfo.daysInMonth - 6; startDay += 7) {
                let hasOff = false;
                for (let d = startDay; d < startDay + 7 && d <= monthInfo.daysInMonth; d++) {
                    const rawVal = cells[d];
                    const val = rawVal !== undefined && rawVal !== null ? String(rawVal).trim() : "";
                    if (!val) continue;
                    const upperVal = val.toUpperCase();
                    const lowerVal = val.toLowerCase();
                    const symDef = symbols[val] || symbols[upperVal] || symbols[lowerVal] || Object.values(symbols).find(s => (s.code || "").toLowerCase() === lowerVal);

                    const isOff = lowerVal === "off" || upperVal === "CD" || symDef?.type === "off";
                    if (isOff) {
                        hasOff = true;
                        break;
                    }
                }
                if (!hasOff) {
                    warnings.push({
                        type: "warning",
                        staff: staffName,
                        msg: `สัปดาห์ที่ ${Math.ceil(startDay / 7)} (วันที่ ${startDay}-${Math.min(startDay + 6, monthInfo.daysInMonth)}) ไม่มีวันหยุดประจำสัปดาห์ (off หรือ CD)`
                    });
                }
            }

            let consecutiveLeaveCount = 0;
            let leaveWithOffCount = 0;
            let consecutiveSickCount = 0;

            for (let d = 1; d <= monthInfo.daysInMonth; d++) {
                const rawVal = cells[d];
                const val = rawVal !== undefined && rawVal !== null ? String(rawVal).trim() : "";
                const dayObj = monthInfo.days[d - 1];
                const isWeekend = dayObj ? Boolean(dayObj.isWeekend) : false;
                const isHoliday = dayObj ? Boolean(dayObj.isHoliday) : false;
                const isWeekendOrHoliday = isWeekend || isHoliday;

                if (!val) {
                    consecutiveLeaveCount = 0;
                    leaveWithOffCount = 0;
                    consecutiveSickCount = 0;
                    continue;
                }

                const upperVal = val.toUpperCase();
                const lowerVal = val.toLowerCase();
                const symDef = symbols[val] || symbols[upperVal] || symbols[lowerVal] || Object.values(symbols).find(s => (s.code || "").toLowerCase() === lowerVal);
                const leaveRule = (this.store && this.store.getLeaveRuleForCode) ? this.store.getLeaveRuleForCode(val, symDef) : null;

                let pointCost = isWeekendOrHoliday ? 2 : 1;
                if (leaveRule) {
                    if (isHoliday && leaveRule.holidayCost !== undefined) pointCost = Number(leaveRule.holidayCost);
                    else if (isWeekend && leaveRule.weekendCost !== undefined) pointCost = Number(leaveRule.weekendCost);
                    else if (leaveRule.weekdayCost !== undefined) pointCost = Number(leaveRule.weekdayCost);
                    if (isNaN(pointCost) || pointCost < 0) pointCost = 1;

                    // Temporary Warning if scheduled on a disallowed day of week
                    const dayCodes = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
                    const dayNamesTh = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัส", "ศุกร์", "เสาร์"];
                    const cellDt = new Date(monthInfo.year, monthInfo.month - 1, d);
                    const dow = cellDt.getDay();
                    if (leaveRule.allowedDays && leaveRule.allowedDays[dayCodes[dow]] === false) {
                        warnings.push({
                            type: "warning",
                            staff: staffName,
                            msg: `ลง "${leaveRule.code} (${leaveRule.name})" ในวัน${dayNamesTh[dow]}ที่ ${d} ซึ่งไม่ได้ติ๊กอนุญาตในเงื่อนไขวันลา`
                        });
                    }
                    if (leaveRule.minTenureDays > 0 && staff.contractStartDate) {
                        const hireDt = new Date(staff.contractStartDate);
                        if (!isNaN(hireDt.getTime())) {
                            const tenureDays = Math.floor((cellDt - hireDt) / (1000 * 60 * 60 * 24));
                            if (tenureDays < leaveRule.minTenureDays) {
                                warnings.push({
                                    type: "warning",
                                    staff: staffName,
                                    msg: `ใช้สิทธิ์ "${leaveRule.code} (${leaveRule.name})" วันที่ ${d} แต่อายุงานยังไม่ครบ ${leaveRule.minTenureDays} วัน`
                                });
                            }
                        }
                    }
                }

                const isOff = lowerVal === "off" || upperVal === "CD" || symDef?.type === "off";
                const isSick = upperVal === "S" || symDef?.leaveType === "S";
                const isUnpaid = lowerVal === "w/o" || upperVal.startsWith("W/O") || symDef?.type === "unpaid" || symDef?.leaveType === "wo";
                const isCO = upperVal === "CO" || symDef?.leaveType === "CO";
                const isV = upperVal === "V" || symDef?.leaveType === "V";
                const isPH = upperVal === "PH" || symDef?.leaveType === "PH";
                const isGeneralLeave = isCO || isV || isPH || isUnpaid || symDef?.type === "leave";

                if (isGeneralLeave) {
                    consecutiveLeaveCount++;
                    leaveWithOffCount++;
                    consecutiveSickCount = 0;

                    if (isCO) leaveUsageSummary[staff.id].CO += pointCost;
                    if (isV) leaveUsageSummary[staff.id].V += pointCost;
                    if (isPH) leaveUsageSummary[staff.id].PH += pointCost;
                    if (isUnpaid) leaveUsageSummary[staff.id].wo += pointCost;

                    if (consecutiveLeaveCount > 4) {
                        warnings.push({
                            type: "danger",
                            staff: staffName,
                            msg: `มีการลาติดต่อกันเกิน 4 วัน (วันที่ ${d - consecutiveLeaveCount + 1} ถึง ${d}) ซึ่งผิดเงื่อนไขการลา`
                        });
                    }

                    if (leaveWithOffCount > 4) {
                        warnings.push({
                            type: "warning",
                            staff: staffName,
                            msg: `มีการลารวมต่อเนื่องเกินโควตา 3 วัน + วันหยุดสัปดาห์ (ช่วงวันที่ ${d - leaveWithOffCount + 1} ถึง ${d})`
                        });
                    }
                } else if (isOff) {
                    consecutiveLeaveCount = 0;
                    consecutiveSickCount = 0;
                    if (leaveWithOffCount > 0 && leaveWithOffCount <= 3) {
                        leaveWithOffCount++;
                    } else {
                        leaveWithOffCount = 0;
                    }
                } else if (isSick) {
                    consecutiveLeaveCount = 0;
                    leaveWithOffCount = 0;
                    consecutiveSickCount++;
                    leaveUsageSummary[staff.id].S += 1;

                    if (consecutiveSickCount > 3) {
                        warnings.push({
                            type: "info",
                            staff: staffName,
                            msg: `มีการลาป่วย (S) ติดต่อกันเกิน 3 วัน ในสัปดาห์ (หากเกิดจากอุบัติเหตุใหญ่สามารถบันทึกต่อเนื่องได้สูงสุด 30 วัน)`
                        });
                    }
                } else {
                    consecutiveLeaveCount = 0;
                    leaveWithOffCount = 0;
                    consecutiveSickCount = 0;
                }
            }

            if (staff.position !== "Part-time") {
                if (leaveUsageSummary[staff.id].PH > 12) {
                    const excess = leaveUsageSummary[staff.id].PH - 12;
                    warnings.push({
                        type: "danger",
                        staff: staffName,
                        msg: `ใช้วันลาหยุดตามประเพณี (PH) เกินโควตา 12 แต้มไป ${excess} แต้ม ระบบจะปรับเป็น 'w/o' (หักเงิน) อัตโนมัติ`
                    });
                }
                if (leaveUsageSummary[staff.id].CO > 3) {
                    const excess = leaveUsageSummary[staff.id].CO - 3;
                    warnings.push({
                        type: "danger",
                        staff: staffName,
                        msg: `ใช้วันลากิจ (CO) เกินโควตา 3 วันไป ${excess} วัน ระบบจะปรับเป็น 'w/o' (หักเงิน) อัตโนมัติ`
                    });
                }
            }
        });

        const warningsContainer = document.getElementById("roster-validation-warnings");
        if (!warningsContainer) return;

        if (warnings.length === 0) {
            warningsContainer.innerHTML = `
                <div class="alert alert-success d-flex align-items-center justify-content-center text-center mb-3">
                    <i data-lucide="check-circle" class="me-2" style="width: 18px; height: 18px; color: #16a34a; flex-shrink: 0;"></i>
                    <span><strong>ตารางงานถูกต้องตามเงื่อนไข:</strong> ไม่พบข้อผิดพลาดของวันหยุดและการลาของพนักงานในเดือนนี้</span>
                </div>
            `;
        } else {
            warningsContainer.innerHTML = `
                <div class="alert alert-warning mb-3 text-center">
                    <div style="font-weight: 600; margin-bottom: 0.35rem; display: flex; align-items: center; justify-content: center; gap: 0.5rem; text-align: center;">
                        <i data-lucide="alert-triangle" style="width: 18px; height: 18px; color: #d97706; flex-shrink: 0;"></i>
                        <span>แจ้งเตือนข้อกำหนดตารางงานและการลา (${warnings.length} รายการ):</span>
                    </div>
                    <ul class="validation-warning-list mb-0" style="list-style: none; padding-left: 0; text-align: center;">
                        ${warnings.map(w => `<li style="margin-top: 3px;"><strong>${w.staff}:</strong> ${w.msg}</li>`).join('')}
                    </ul>
                </div>
            `;
        }
        if (window.lucide) window.lucide.createIcons();
    }

    printRoster() {
        const monthInfo = this.getMonthInfo(this.currentMonthKey);
        const staffList = this.store.getStaffList();
        const activeRoster = this.store.getRoster(this.currentMonthKey);
        const holidays = this.store.getHolidays();
        const holidaysInMonth = monthInfo.days.filter(d => d.isHoliday);

        const printWindow = window.open("", "_blank", "width=1200,height=800");
        if (!printWindow) {
            alert("กรุณาอนุญาต Pop-up เพื่อเปิดหน้าพิมพ์ตารางงาน");
            return;
        }

        const printHtml = `
            <!DOCTYPE html>
            <html lang="th">
            <head>
                <meta charset="UTF-8">
                <title>ตารางงานพนักงาน - ${monthInfo.monthLabel}</title>
                <style>
                    * {
                        box-sizing: border-box;
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                        color-adjust: exact !important;
                    }
                    @page {
                        size: A4 landscape;
                        margin: 6mm 8mm;
                    }
                    html, body {
                        height: 100%;
                        min-height: 100%;
                        margin: 0;
                        padding: 0;
                        background: #fff;
                    }
                    body {
                        font-family: 'Prompt', 'Segoe UI', Tahoma, sans-serif;
                        color: #0f172a;
                        font-size: 11px;
                        display: flex;
                        flex-direction: column;
                        justify-content: center;
                        align-items: center;
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                    }
                    .print-page-wrapper {
                        width: 100%;
                        max-width: 100%;
                        margin: auto 0;
                        display: flex;
                        flex-direction: column;
                        padding: 6px 0;
                    }
                    .roster-print-header {
                        display: flex;
                        justify-content: space-between;
                        align-items: center;
                        margin-bottom: 12px;
                    }
                    .header-left {
                        display: flex;
                        align-items: center;
                        gap: 12px;
                    }
                    .brand-title {
                        font-size: 24px;
                        font-weight: 800;
                        letter-spacing: 1px;
                        color: #0f172a;
                        line-height: 1.1;
                    }
                    .brand-subtitle {
                        font-size: 11px;
                        font-weight: 700;
                        color: #475569;
                        letter-spacing: 0.5px;
                    }
                    .header-right {
                        background-color: #fef08a !important;
                        padding: 6px 16px;
                        border-radius: 6px;
                        font-size: 11px;
                        font-weight: 600;
                        border: 1px solid #eab308 !important;
                    }
                    .header-right table td {
                        padding: 2px 4px;
                    }
                    table.roster-table {
                        width: 100%;
                        border-collapse: collapse;
                        text-align: center;
                        font-size: 10.5px;
                        table-layout: fixed;
                    }
                    table.roster-table th, table.roster-table td {
                        border: 1px solid #64748b !important;
                        padding: 3px 1px;
                        height: 28px;
                    }
                    th.th-blue {
                        background-color: #93c5fd !important;
                        font-weight: 700;
                        color: #1e3a8a !important;
                        font-size: 10.5px;
                    }
                    th.th-red {
                        background-color: #dc2626 !important;
                        color: #ffffff !important;
                        font-weight: 700;
                        font-size: 10.5px;
                    }
                    td.td-nickname {
                        font-weight: 700;
                        background-color: #ffffff !important;
                        padding: 0 4px;
                        text-align: center;
                        white-space: nowrap;
                        color: #0f172a;
                        font-size: 11px;
                    }
                    td.td-pos {
                        background-color: #ffffff !important;
                        padding: 2px;
                        text-align: center;
                        white-space: nowrap;
                    }
                    .pos-badge {
                        display: inline-block;
                        border-radius: 9999px;
                        padding: 2px 6px;
                        font-size: 8.5px;
                        font-weight: 700;
                    }
                    .pos-badge.full-time {
                        background-color: #ffedd5 !important;
                        color: #c2410c !important;
                        border: 1px solid #fed7aa !important;
                    }
                    .pos-badge.part-time {
                        background-color: #fef3c7 !important;
                        color: #92400e !important;
                        border: 1px solid #fde68a !important;
                    }
                    .roster-cell-print {
                        position: relative;
                        font-weight: 700;
                        font-size: 11px;
                        line-height: 1;
                    }
                    .roster-bottom-section {
                        display: flex;
                        justify-content: space-between;
                        margin-top: 14px;
                        font-size: 10px;
                        gap: 16px;
                    }
                    .bottom-left-box {
                        width: 42%;
                        border: 1px solid #64748b !important;
                        padding: 8px 12px;
                        min-height: 80px;
                        background: #fff;
                        border-radius: 4px;
                    }
                    .bottom-right-legend {
                        width: 58%;
                        border: 1px solid #cbd5e1 !important;
                        padding: 8px 12px;
                        background: #f8fafc !important;
                        border-radius: 4px;
                    }
                    .legend-grid {
                        display: grid;
                        grid-template-columns: repeat(2, 1fr);
                        gap: 5px 12px;
                    }
                    .legend-row {
                        display: flex;
                        align-items: center;
                        gap: 6px;
                        font-size: 9.5px;
                    }
                    .badge-box {
                        min-width: 28px;
                        height: 18px;
                        display: inline-flex;
                        align-items: center;
                        justify-content: center;
                        font-size: 9px;
                        font-weight: 800;
                        border: 1px solid rgba(0,0,0,0.15) !important;
                        border-radius: 3px;
                    }
                </style>
            </head>
            <body>
                <div class="print-page-wrapper">
                    <div class="roster-print-header">
                        <div class="header-left">
                            <div>
                                <div class="brand-title">NIMBUS</div>
                                <div class="brand-subtitle">COFFEE AND CHILL</div>
                            </div>
                        </div>
                        <div class="header-right">
                            <table>
                                <tr>
                                    <td>Section :</td>
                                    <td><strong>Nimbus Staff</strong></td>
                                </tr>
                                <tr>
                                    <td>Month :</td>
                                    <td><strong>${monthInfo.thaiMonthName} ${monthInfo.thaiYearFull}</strong></td>
                                </tr>
                            </table>
                        </div>
                    </div>

                    <table class="roster-table">
                        <thead>
                            <tr>
                                <th rowspan="2" class="th-blue" style="width: 70px; line-height: 1.3;">
                                    <div>${monthInfo.thaiMonthName}</div>
                                    <div>${monthInfo.thaiYearFull}</div>
                                </th>
                                <th class="th-blue" style="width: 65px;">Nick Name</th>
                                <th class="th-blue" style="width: 75px;">Position</th>
                                ${monthInfo.days.map(d => {
                                    const isRed = d.isSunday || d.isHoliday;
                                    return `<th class="${isRed ? 'th-red' : 'th-blue'}">${d.dayOfWeekName}</th>`;
                                }).join('')}
                            </tr>
                            <tr>
                                <th class="th-blue"></th>
                                <th class="th-blue"></th>
                                ${monthInfo.days.map(d => {
                                    const isRed = d.isSunday || d.isHoliday;
                                    return `<th class="${isRed ? 'th-red' : 'th-blue'}">${d.dayNumber}</th>`;
                                }).join('')}
                            </tr>
                        </thead>
                        <tbody>
                            ${staffList.map((staff, staffIdx) => {
                                const cells = (activeRoster.cells && activeRoster.cells[staff.id]) || {};
                                const monthCellHtml = staffIdx === 0
                                    ? `<td rowspan="${staffList.length}" style="font-weight: 700; vertical-align: middle; text-align: center; background-color: #f1f5f9 !important; color: #0f172a !important; border: 1px solid #64748b !important; font-size: 11px; line-height: 1.3;"><div>${monthInfo.thaiMonthName}</div><div>${monthInfo.thaiYearFull}</div></td>`
                                    : '';
                                const isPartTime = (staff.position || '').toLowerCase().includes('part-time');
                                const posClass = isPartTime ? 'part-time' : 'full-time';

                                return `
                                    <tr>
                                        ${monthCellHtml}
                                        <td class="td-nickname">${staff.nickname || staff.fullName}</td>
                                        <td class="td-pos">
                                            <span class="pos-badge ${posClass}">${staff.position || 'Full-Time'}</span>
                                        </td>
                                        ${monthInfo.days.map(d => {
                                            const val = (cells[d.dayNumber] || '').trim();
                                            const cellKey = `${staff.id}_${d.dayNumber}`;
                                            const customColor = (activeRoster.cellColors && activeRoster.cellColors[cellKey]) || '';
                                            const symDef = this.symbolLegends[val] || this.symbolLegends[val.toUpperCase()];
                                            let bg = '#ffffff';
                                            let textCol = '#0f172a';
                                            
                                            if (customColor) {
                                                bg = customColor;
                                            } else if (symDef) {
                                                bg = symDef.bg;
                                                textCol = symDef.color;
                                            } else if (val === 'off' || val === 'PH') {
                                                bg = '#dc2626';
                                                textCol = '#ffffff';
                                            }

                                            return `
                                                <td class="roster-cell-print" style="background-color: ${bg} !important; color: ${textCol} !important;">
                                                    <span>${val}</span>
                                                </td>
                                            `;
                                        }).join('')}
                                    </tr>
                                `;
                            }).join('')}
                        </tbody>
                    </table>

                    <div class="roster-bottom-section">
                        <div class="bottom-left-box">
                            <div><strong>Remarks :</strong> ${activeRoster.remarks || ''}</div>
                            <div style="margin-top: 6px;"><strong>Public Holiday :</strong></div>
                            <div style="margin-top: 3px; font-size: 9.5px; color: #475569;">
                                ${holidaysInMonth.length > 0 ? holidaysInMonth.map(h => `
                                    <div>• <strong>${h.dayNumber}/${monthInfo.month}/${monthInfo.thaiYearShort}</strong> ${h.holidayName}</div>
                                `).join('') : '<div>- ไม่มีวันหยุดนักขัตฤกษ์ในเดือนนี้ -</div>'}
                            </div>
                        </div>

                        <div class="bottom-right-legend">
                            <div class="legend-grid">
                                ${Object.keys(this.symbolLegends).map(sym => {
                                    const leg = this.symbolLegends[sym];
                                    const cleanDesc = (leg.name || leg.label || "").replace(/\(.*?\)/g, "").trim();
                                    return `
                                        <div class="legend-row">
                                            <span class="badge-box" style="background-color: ${leg.bg} !important; color: ${leg.color} !important;">
                                                ${sym}
                                            </span>
                                            <span style="color: #334155; white-space: nowrap;">: ${cleanDesc}</span>
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                        </div>
                    </div>
                </div>

                <script>
                    window.onload = function() {
                        setTimeout(() => {
                            window.focus();
                            window.print();
                        }, 600);
                    };
                </script>
            </body>
            </html>
        `;

        printWindow.document.open();
        printWindow.document.write(printHtml);
        printWindow.document.close();
    }

    // =========================================================================
    // ROSTER PDF TEMPLATE CUSTOMIZER & DYNAMIC BUILDER
    // =========================================================================

    initPdfTemplateModalEvents() {
        const modal = document.getElementById("modal-roster-pdf-template");
        if (!modal) return;

        // Sliders & Value Display Listeners
        const rangeInputs = [
            { id: "pdf-tpl-topoffset", valId: "val-pdf-tpl-topoffset" },
            { id: "pdf-tpl-margin-side", valId: "val-pdf-tpl-margin-side" },
            { id: "pdf-tpl-margin-top", valId: "val-pdf-tpl-margin-top" },
            { id: "pdf-tpl-width", valId: "val-pdf-tpl-width" },
            { id: "pdf-tpl-rowheight", valId: "val-pdf-tpl-rowheight" },
            { id: "pdf-tpl-fontsize", valId: "val-pdf-tpl-fontsize" },
            { id: "pdf-tpl-padding", valId: "val-pdf-tpl-padding" }
        ];

        rangeInputs.forEach(({ id, valId }) => {
            const input = document.getElementById(id);
            const valSpan = document.getElementById(valId);
            if (input) {
                input.addEventListener("input", (e) => {
                    if (valSpan) valSpan.textContent = e.target.value;
                    this.updatePdfLivePreview();
                });
            }
        });

        // Selects & Checkboxes Listeners
        const otherInputs = [
            "pdf-tpl-orientation",
            "pdf-tpl-halign",
            "pdf-tpl-valign",
            "pdf-tpl-show-header",
            "pdf-tpl-show-remarks",
            "pdf-tpl-show-legends"
        ];

        otherInputs.forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.addEventListener("change", () => {
                    const valign = document.getElementById("pdf-tpl-valign")?.value;
                    const topBox = document.getElementById("pdf-tpl-topoffset-box");
                    if (topBox) {
                        topBox.style.opacity = (valign === "center") ? "0.4" : "1";
                    }
                    this.updatePdfLivePreview();
                });
            }
        });

        // Quick Presets Buttons
        document.getElementById("btn-pdf-preset-balanced")?.addEventListener("click", () => {
            this.applyTemplatePreset({
                orientation: "landscape",
                horizontalAlign: "center",
                verticalAlign: "center",
                topOffsetMm: 10,
                marginSideMm: 10,
                marginTopMm: 10,
                contentWidthPx: 1060,
                rowHeightPx: 28,
                fontSizePx: 11,
                paddingPx: 16,
                showHeader: true,
                showRemarks: true,
                showLegends: true
            });
        });

        document.getElementById("btn-pdf-preset-fullwidth")?.addEventListener("click", () => {
            this.applyTemplatePreset({
                orientation: "landscape",
                horizontalAlign: "center",
                verticalAlign: "center",
                topOffsetMm: 6,
                marginSideMm: 6,
                marginTopMm: 6,
                contentWidthPx: 1100,
                rowHeightPx: 30,
                fontSizePx: 11.5,
                paddingPx: 8,
                showHeader: true,
                showRemarks: true,
                showLegends: true
            });
        });

        document.getElementById("btn-pdf-preset-compact")?.addEventListener("click", () => {
            this.applyTemplatePreset({
                orientation: "landscape",
                horizontalAlign: "center",
                verticalAlign: "center",
                topOffsetMm: 14,
                marginSideMm: 14,
                marginTopMm: 14,
                contentWidthPx: 1000,
                rowHeightPx: 24,
                fontSizePx: 10,
                paddingPx: 12,
                showHeader: true,
                showRemarks: true,
                showLegends: true
            });
        });

        // Action Buttons (Save, Download, Reset)
        document.getElementById("btn-pdf-reset-template")?.addEventListener("click", () => {
            if (confirm("ต้องการคืนค่าแม่แบบ PDF เป็นค่าเริ่มต้นหรือไม่?")) {
                this.resetPdfTemplate();
            }
        });

        document.querySelectorAll(".btn-pdf-save-template-act").forEach(btn => {
            btn.addEventListener("click", () => {
                this.savePdfTemplate();
            });
        });

        document.querySelectorAll(".btn-pdf-test-download-act").forEach(btn => {
            btn.addEventListener("click", () => {
                const tpl = this.getTemplateFromForm();
                this.downloadRosterPdf(this.currentMonthKey, tpl);
            });
        });
    }

    openPdfTemplateModal() {
        const modal = document.getElementById("modal-roster-pdf-template");
        if (!modal) return;

        const tpl = this.store.getRosterPdfTemplate();
        this.populateTemplateForm(tpl);
        this.updatePdfLivePreview();

        modal.classList.remove("hidden");
        if (window.lucide) window.lucide.createIcons();
    }

    populateTemplateForm(tpl) {
        const setVal = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.value = val;
        };
        const setCheck = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.checked = !!val;
        };
        const setText = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.textContent = val;
        };

        setVal("pdf-tpl-orientation", tpl.orientation || "landscape");
        setVal("pdf-tpl-halign", tpl.horizontalAlign || "center");
        setVal("pdf-tpl-valign", tpl.verticalAlign || "center");
        setVal("pdf-tpl-topoffset", tpl.topOffsetMm || 10);
        setText("val-pdf-tpl-topoffset", tpl.topOffsetMm || 10);

        setVal("pdf-tpl-margin-side", tpl.marginSideMm !== undefined ? tpl.marginSideMm : 10);
        setText("val-pdf-tpl-margin-side", tpl.marginSideMm !== undefined ? tpl.marginSideMm : 10);

        setVal("pdf-tpl-margin-top", tpl.marginTopMm !== undefined ? tpl.marginTopMm : 10);
        setText("val-pdf-tpl-margin-top", tpl.marginTopMm !== undefined ? tpl.marginTopMm : 10);

        setVal("pdf-tpl-width", tpl.contentWidthPx || 1060);
        setText("val-pdf-tpl-width", tpl.contentWidthPx || 1060);

        setVal("pdf-tpl-rowheight", tpl.rowHeightPx || 28);
        setText("val-pdf-tpl-rowheight", tpl.rowHeightPx || 28);

        setVal("pdf-tpl-fontsize", tpl.fontSizePx || 11);
        setText("val-pdf-tpl-fontsize", tpl.fontSizePx || 11);

        setVal("pdf-tpl-padding", tpl.paddingPx !== undefined ? tpl.paddingPx : 16);
        setText("val-pdf-tpl-padding", tpl.paddingPx !== undefined ? tpl.paddingPx : 16);

        setCheck("pdf-tpl-show-header", tpl.showHeader !== undefined ? tpl.showHeader : true);
        setCheck("pdf-tpl-show-remarks", tpl.showRemarks !== undefined ? tpl.showRemarks : true);
        setCheck("pdf-tpl-show-legends", tpl.showLegends !== undefined ? tpl.showLegends : true);

        const topBox = document.getElementById("pdf-tpl-topoffset-box");
        if (topBox) {
            topBox.style.opacity = (tpl.verticalAlign === "center") ? "0.4" : "1";
        }
    }

    getTemplateFromForm() {
        return {
            orientation: document.getElementById("pdf-tpl-orientation")?.value || "landscape",
            horizontalAlign: document.getElementById("pdf-tpl-halign")?.value || "center",
            verticalAlign: document.getElementById("pdf-tpl-valign")?.value || "center",
            topOffsetMm: Number(document.getElementById("pdf-tpl-topoffset")?.value || 10),
            marginSideMm: Number(document.getElementById("pdf-tpl-margin-side")?.value || 10),
            marginTopMm: Number(document.getElementById("pdf-tpl-margin-top")?.value || 10),
            contentWidthPx: Number(document.getElementById("pdf-tpl-width")?.value || 1060),
            rowHeightPx: Number(document.getElementById("pdf-tpl-rowheight")?.value || 28),
            fontSizePx: Number(document.getElementById("pdf-tpl-fontsize")?.value || 11),
            paddingPx: Number(document.getElementById("pdf-tpl-padding")?.value || 16),
            showHeader: document.getElementById("pdf-tpl-show-header") ? document.getElementById("pdf-tpl-show-header").checked : true,
            showRemarks: document.getElementById("pdf-tpl-show-remarks") ? document.getElementById("pdf-tpl-show-remarks").checked : true,
            showLegends: document.getElementById("pdf-tpl-show-legends") ? document.getElementById("pdf-tpl-show-legends").checked : true,
            scale: 2
        };
    }

    applyTemplatePreset(preset) {
        this.populateTemplateForm(preset);
        this.updatePdfLivePreview();
        if (window.showToast) {
            window.showToast("⚡ ปรับใช้พรีเซ็ตเรียบร้อยแล้ว (สามารถกดบันทึกเพื่อใช้เป็นแม่แบบได้ทันที)", "info");
        }
    }

    savePdfTemplate() {
        const tpl = this.getTemplateFromForm();
        this.store.saveRosterPdfTemplate(tpl);

        const modal = document.getElementById("modal-roster-pdf-template");
        if (modal) modal.classList.add("hidden");

        if (window.showToast) {
            window.showToast("💾 บันทึกแม่แบบ PDF ตารางงานเรียบร้อยแล้ว! ทุกการดาวน์โหลดและบันทึก Google Drive จะใช้แม่แบบนี้", "success", 5000);
        } else {
            alert("บันทึกแม่แบบ PDF ตารางงานเรียบร้อยแล้ว");
        }
    }

    resetPdfTemplate() {
        const def = this.store.resetRosterPdfTemplate();
        this.populateTemplateForm(def);
        this.updatePdfLivePreview();
        if (window.showToast) {
            window.showToast("🔄 คืนค่าแม่แบบ PDF เริ่มต้นเรียบร้อยแล้ว", "info");
        }
    }

    renderRosterHtmlForTemplate(monthKey, tpl) {
        const monthInfo = this.getMonthInfo(monthKey);
        const staffList = this.store.getStaffList();
        const activeRoster = this.store.getRoster(monthKey);
        const holidaysInMonth = monthInfo.days.filter(d => d.isHoliday);

        const widthPx = tpl.contentWidthPx || 1060;
        const padPx = tpl.paddingPx !== undefined ? tpl.paddingPx : 16;
        const rowH = tpl.rowHeightPx || 28;
        const fontSz = tpl.fontSizePx || 11;
        const headerThemeBg = tpl.themeColor || "#93c5fd";
        const headerThemeCol = tpl.themeTextColor || "#1e3a8a";

        let headerHtml = "";
        if (tpl.showHeader) {
            headerHtml = `
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                    <div>
                        <div style="font-size: 26px; font-weight: 800; letter-spacing: 1px; color: #0f172a; line-height: 1.1;">NIMBUS</div>
                        <div style="font-size: 11px; font-weight: 700; color: #475569; letter-spacing: 0.5px;">COFFEE AND CHILL</div>
                    </div>
                    <div style="background-color: #fef08a; padding: 6px 18px; border-radius: 6px; font-size: 11px; font-weight: 600; border: 1px solid #eab308;">
                        <table style="border-collapse: collapse;">
                            <tr><td style="padding: 2px 6px;">Section :</td><td style="padding: 2px 6px;"><strong>Nimbus Staff</strong></td></tr>
                            <tr><td style="padding: 2px 6px;">Month :</td><td style="padding: 2px 6px;"><strong>${monthInfo.thaiMonthName} ${monthInfo.thaiYearFull}</strong></td></tr>
                        </table>
                    </div>
                </div>
            `;
        }

        let bottomHtml = "";
        if (tpl.showRemarks || tpl.showLegends) {
            const remarksColWidth = tpl.showLegends ? (tpl.showRemarks ? "42%" : "0%") : "100%";
            const legendsColWidth = tpl.showRemarks ? (tpl.showLegends ? "58%" : "0%") : "100%";

            bottomHtml = `
                <div style="display: flex; justify-content: space-between; margin-top: 14px; font-size: 10px; gap: 16px;">
                    ${tpl.showRemarks ? `
                        <div style="width: ${remarksColWidth}; border: 1px solid #64748b; padding: 8px 12px; min-height: 80px; background: #fff; border-radius: 4px;">
                            <div><strong>Remarks :</strong> ${activeRoster.remarks || ''}</div>
                            <div style="margin-top: 6px;"><strong>Public Holiday :</strong></div>
                            <div style="margin-top: 3px; font-size: 9.5px; color: #475569;">
                                ${holidaysInMonth.length > 0 ? holidaysInMonth.map(h => `
                                    <div>• <strong>${h.dayNumber}/${monthInfo.month}/${monthInfo.thaiYearShort}</strong> ${h.holidayName}</div>
                                `).join('') : '<div>- ไม่มีวันหยุดนักขัตฤกษ์ในเดือนนี้ -</div>'}
                            </div>
                        </div>
                    ` : ''}

                    ${tpl.showLegends ? `
                        <div style="width: ${legendsColWidth}; border: 1px solid #cbd5e1; padding: 8px 12px; background: #f8fafc; border-radius: 4px;">
                            <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 5px 12px;">
                                ${Object.keys(this.symbolLegends).map(sym => {
                                    const leg = this.symbolLegends[sym];
                                    const cleanDesc = (leg.name || leg.label || "").replace(/\(.*?\)/g, "").trim();
                                    return `
                                        <div style="display: flex; align-items: center; gap: 6px; font-size: 9.5px;">
                                            <span style="min-width: 28px; height: 18px; display: inline-flex; align-items: center; justify-content: center; font-size: 9px; font-weight: 800; border: 1px solid rgba(0,0,0,0.15); border-radius: 3px; background-color: ${leg.bg}; color: ${leg.color};">
                                                ${sym}
                                            </span>
                                            <span style="color: #334155; white-space: nowrap;">: ${cleanDesc}</span>
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                        </div>
                    ` : ''}
                </div>
            `;
        }

        return `
            <div style="width: ${widthPx}px; background: #ffffff; padding: ${padPx}px; box-sizing: border-box; font-family: 'Prompt', 'Segoe UI', Tahoma, sans-serif; color: #0f172a; font-size: ${fontSz}px;">
                ${headerHtml}
                <table style="width: 100%; border-collapse: collapse; text-align: center; font-size: ${fontSz}px; table-layout: fixed;">
                    <thead>
                        <tr>
                            <th rowspan="2" style="background-color: ${headerThemeBg}; font-weight: 700; color: ${headerThemeCol}; border: 1px solid #64748b; width: 68px; line-height: 1.3;">
                                <div>${monthInfo.thaiMonthName}</div>
                                <div>${monthInfo.thaiYearFull}</div>
                            </th>
                            <th style="background-color: ${headerThemeBg}; font-weight: 700; color: ${headerThemeCol}; border: 1px solid #64748b; width: 65px;">Nick Name</th>
                            <th style="background-color: ${headerThemeBg}; font-weight: 700; color: ${headerThemeCol}; border: 1px solid #64748b; width: 75px;">Position</th>
                            ${monthInfo.days.map(d => {
                                const isRed = d.isSunday || d.isHoliday;
                                return `<th style="background-color: ${isRed ? '#dc2626' : headerThemeBg}; color: ${isRed ? '#ffffff' : headerThemeCol}; font-weight: 700; border: 1px solid #64748b; height: 26px;">${d.dayOfWeekName}</th>`;
                            }).join('')}
                        </tr>
                        <tr>
                            <th style="background-color: ${headerThemeBg}; border: 1px solid #64748b;"></th>
                            <th style="background-color: ${headerThemeBg}; border: 1px solid #64748b;"></th>
                            ${monthInfo.days.map(d => {
                                const isRed = d.isSunday || d.isHoliday;
                                return `<th style="background-color: ${isRed ? '#dc2626' : headerThemeBg}; color: ${isRed ? '#ffffff' : headerThemeCol}; font-weight: 700; border: 1px solid #64748b; height: 26px;">${d.dayNumber}</th>`;
                            }).join('')}
                        </tr>
                    </thead>
                    <tbody>
                        ${staffList.map((staff, staffIdx) => {
                            const cells = (activeRoster.cells && activeRoster.cells[staff.id]) || {};
                            const monthCellHtml = staffIdx === 0
                                ? `<td rowspan="${staffList.length}" style="font-weight: 700; vertical-align: middle; text-align: center; background-color: #f1f5f9; color: #0f172a; border: 1px solid #64748b; font-size: ${fontSz}px; line-height: 1.3;"><div>${monthInfo.thaiMonthName}</div><div>${monthInfo.thaiYearFull}</div></td>`
                                : '';
                            const isPartTime = (staff.position || '').toLowerCase().includes('part-time');
                            const posBg = isPartTime ? '#fef3c7' : '#ffedd5';
                            const posCol = isPartTime ? '#92400e' : '#c2410c';
                            const posBorder = isPartTime ? '#fde68a' : '#fed7aa';

                            return `
                                <tr>
                                    ${monthCellHtml}
                                    <td style="font-weight: 700; background-color: #ffffff; padding: 0 4px; text-align: center; white-space: nowrap; color: #0f172a; font-size: ${fontSz}px; border: 1px solid #64748b; height: ${rowH}px;">${staff.nickname || staff.fullName}</td>
                                    <td style="background-color: #ffffff; padding: 2px; text-align: center; white-space: nowrap; border: 1px solid #64748b;">
                                        <span style="display: inline-block; border-radius: 9999px; padding: 2px 6px; font-size: 8.5px; font-weight: 700; background-color: ${posBg}; color: ${posCol}; border: 1px solid ${posBorder};">${staff.position || 'Full-Time'}</span>
                                    </td>
                                    ${monthInfo.days.map(d => {
                                        const val = (cells[d.dayNumber] || '').trim();
                                        const cellKey = `${staff.id}_${d.dayNumber}`;
                                        const customColor = (activeRoster.cellColors && activeRoster.cellColors[cellKey]) || '';
                                        const symDef = this.symbolLegends[val] || this.symbolLegends[val.toUpperCase()];
                                        let bg = '#ffffff';
                                        let textCol = '#0f172a';
                                        
                                        if (customColor) {
                                            bg = customColor;
                                        } else if (symDef) {
                                            bg = symDef.bg;
                                            textCol = symDef.color;
                                        } else if (val === 'off' || val === 'PH') {
                                            bg = '#dc2626';
                                            textCol = '#ffffff';
                                        }

                                        return `
                                            <td style="position: relative; font-weight: 700; font-size: ${fontSz}px; background-color: ${bg}; color: ${textCol}; border: 1px solid #64748b; height: ${rowH}px;">
                                                <span>${val}</span>
                                            </td>
                                        `;
                                    }).join('')}
                                </tr>
                            `;
                        }).join('')}
                    </tbody>
                </table>
                ${bottomHtml}
            </div>
        `;
    }

    updatePdfLivePreview() {
        const paperEl = document.getElementById("pdf-simulated-paper");
        const boxEl = document.getElementById("pdf-simulated-content-box");
        const innerEl = document.getElementById("pdf-simulated-inner-preview");
        const statsEl = document.getElementById("pdf-preview-stats");
        if (!paperEl || !boxEl || !innerEl) return;

        const tpl = this.getTemplateFromForm();
        const isPortrait = (tpl.orientation === "portrait");
        paperEl.style.aspectRatio = isPortrait ? "210/297" : "297/210";
        paperEl.style.maxWidth = isPortrait ? "420px" : "720px";

        // Render HTML content into preview container
        innerEl.style.width = `${tpl.contentWidthPx}px`;
        innerEl.innerHTML = this.renderRosterHtmlForTemplate(this.currentMonthKey, tpl);

        // Calculate proportions
        const pageWidthMm = isPortrait ? 210 : 297;
        const pageHeightMm = isPortrait ? 297 : 210;
        const marginSideMm = tpl.marginSideMm;
        const marginTopMm = tpl.marginTopMm;

        const maxContentWidthMm = Math.max(10, pageWidthMm - (marginSideMm * 2));
        const maxContentHeightMm = Math.max(10, pageHeightMm - (marginTopMm * 2));

        // Get inner rendered height
        const contentWidthPx = tpl.contentWidthPx;
        const contentHeightPx = innerEl.offsetHeight || 420;

        let renderWidthMm = maxContentWidthMm;
        let renderHeightMm = (contentHeightPx * renderWidthMm) / contentWidthPx;

        if (renderHeightMm > maxContentHeightMm) {
            renderHeightMm = maxContentHeightMm;
            renderWidthMm = (contentWidthPx * renderHeightMm) / contentHeightPx;
        }

        // Horizontal Align
        let posXmm = 0;
        if (tpl.horizontalAlign === "left") {
            posXmm = marginSideMm;
        } else if (tpl.horizontalAlign === "right") {
            posXmm = pageWidthMm - renderWidthMm - marginSideMm;
        } else {
            posXmm = (pageWidthMm - renderWidthMm) / 2;
        }

        // Vertical Align
        let posYmm = 0;
        if (tpl.verticalAlign === "top") {
            posYmm = marginTopMm;
        } else if (tpl.verticalAlign === "custom") {
            posYmm = tpl.topOffsetMm;
        } else {
            posYmm = (pageHeightMm - renderHeightMm) / 2;
        }

        // Apply percentages to simulated paper
        boxEl.style.left = `${(posXmm / pageWidthMm) * 100}%`;
        boxEl.style.top = `${(posYmm / pageHeightMm) * 100}%`;
        boxEl.style.width = `${(renderWidthMm / pageWidthMm) * 100}%`;
        boxEl.style.height = `${(renderHeightMm / pageHeightMm) * 100}%`;

        // Scale inner element to fill the box precisely
        setTimeout(() => {
            const actualBoxWidth = boxEl.clientWidth;
            const scaleRatio = actualBoxWidth / contentWidthPx;
            innerEl.style.transform = `scale(${scaleRatio})`;
        }, 30);

        if (statsEl) {
            statsEl.textContent = `A4 ${isPortrait ? 'Portrait (210x297)' : 'Landscape (297x210)'} • ขนาดพิมพ์: ${renderWidthMm.toFixed(1)} x ${renderHeightMm.toFixed(1)} มม. • ตำแหน่ง: (${posXmm.toFixed(1)}, ${posYmm.toFixed(1)}) มม.`;
        }
    }

    async buildRosterPdfWorker(monthKey = this.currentMonthKey, customTemplate = null) {
        const tpl = customTemplate || this.store.getRosterPdfTemplate();
        const monthInfo = this.getMonthInfo(monthKey);

        const captureWidth = Math.max(1600, (tpl.contentWidthPx || 1060) + 300);

        // Hidden outer container placed at (0,0) with opacity 0.01 so html2canvas doesn't fail bounding-box calculations
        const wrapper = document.createElement("div");
        wrapper.style.position = "fixed";
        wrapper.style.left = "0px";
        wrapper.style.top = "0px";
        wrapper.style.zIndex = "-9999";
        wrapper.style.opacity = "0.01";
        wrapper.style.pointerEvents = "none";
        wrapper.style.overflow = "visible";
        wrapper.style.width = `${captureWidth}px`;
        wrapper.style.margin = "0";
        wrapper.style.padding = "0";

        const printElement = document.createElement("div");
        printElement.style.width = `${tpl.contentWidthPx}px`;
        printElement.style.margin = "0";
        printElement.style.boxSizing = "border-box";
        printElement.innerHTML = this.renderRosterHtmlForTemplate(monthKey, tpl);

        wrapper.appendChild(printElement);
        document.body.appendChild(wrapper);

        const yy = String(monthInfo.year >= 2500 ? (monthInfo.year - 543) : monthInfo.year).slice(-2);
        const mm = String(monthInfo.month).padStart(2, "0");
        const thaiMonth = monthInfo.thaiMonthName;
        const fileName = `${yy}-${mm}${thaiMonth}.pdf`;

        // Small wait for web fonts and layout stability
        await new Promise(r => setTimeout(r, 100));

        try {
            const html2canvasFunc = window.html2canvas || (window.html2pdf && window.html2pdf().html2canvas);
            const jsPDFClass = (window.jspdf && window.jspdf.jsPDF) || window.jsPDF || null;

            if (html2canvasFunc && jsPDFClass) {
                const canvas = await html2canvasFunc(printElement, {
                    scale: tpl.scale || 2,
                    useCORS: true,
                    letterRendering: true,
                    logging: false,
                    scrollX: 0,
                    scrollY: 0,
                    windowWidth: captureWidth
                });

                const isPortrait = (tpl.orientation === "portrait");
                const pdf = new jsPDFClass({
                    orientation: isPortrait ? "portrait" : "landscape",
                    unit: "mm",
                    format: "a4"
                });

                const pageWidthMm = isPortrait ? 210 : 297;
                const pageHeightMm = isPortrait ? 297 : 210;
                const marginSideMm = tpl.marginSideMm !== undefined ? tpl.marginSideMm : 10;
                const marginTopMm = tpl.marginTopMm !== undefined ? tpl.marginTopMm : 10;

                const maxContentWidthMm = Math.max(10, pageWidthMm - (marginSideMm * 2));
                const maxContentHeightMm = Math.max(10, pageHeightMm - (marginTopMm * 2));

                let renderWidthMm = maxContentWidthMm;
                let renderHeightMm = (canvas.height * renderWidthMm) / canvas.width;

                if (renderHeightMm > maxContentHeightMm) {
                    renderHeightMm = maxContentHeightMm;
                    renderWidthMm = (canvas.width * renderHeightMm) / canvas.height;
                }

                // Horizontal alignment (Matching Live Preview 100%)
                let posXmm = 0;
                if (tpl.horizontalAlign === "left") {
                    posXmm = marginSideMm;
                } else if (tpl.horizontalAlign === "right") {
                    posXmm = pageWidthMm - renderWidthMm - marginSideMm;
                } else {
                    posXmm = (pageWidthMm - renderWidthMm) / 2;
                }

                // Vertical alignment (Matching Live Preview 100%)
                let posYmm = 0;
                if (tpl.verticalAlign === "top") {
                    posYmm = marginTopMm;
                } else if (tpl.verticalAlign === "custom") {
                    posYmm = tpl.topOffsetMm;
                } else {
                    posYmm = (pageHeightMm - renderHeightMm) / 2;
                }

                const imgData = canvas.toDataURL("image/jpeg", 0.98);
                pdf.addImage(imgData, "JPEG", posXmm, posYmm, renderWidthMm, renderHeightMm);

                return {
                    fileName,
                    pdf,
                    save: () => pdf.save(fileName),
                    output: (type) => pdf.output(type)
                };
            } else if (window.html2pdf) {
                const opt = {
                    margin: [tpl.marginTopMm, tpl.marginSideMm, tpl.marginTopMm, tpl.marginSideMm],
                    filename: fileName,
                    image: { type: 'jpeg', quality: 0.98 },
                    html2canvas: {
                        scale: tpl.scale || 2,
                        useCORS: true,
                        letterRendering: true,
                        logging: false,
                        scrollX: 0,
                        scrollY: 0,
                        windowWidth: captureWidth
                    },
                    jsPDF: { unit: 'mm', format: 'a4', orientation: tpl.orientation || 'landscape' }
                };
                const worker = window.html2pdf().set(opt).from(printElement);
                return {
                    fileName,
                    worker,
                    save: () => worker.save(),
                    output: (type) => worker.output(type)
                };
            } else {
                throw new Error("ไม่พบไลบรารีสร้าง PDF ในระบบ");
            }
        } finally {
            if (wrapper.parentElement) wrapper.parentElement.removeChild(wrapper);
        }
    }

    async downloadRosterPdf(monthKey = this.currentMonthKey, customTemplate = null) {
        const btn = document.getElementById("btn-roster-download-pdf");
        const originalText = btn ? btn.innerHTML : "";
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `<i data-lucide="loader-2" class="spin"></i> กำลังสร้าง PDF...`;
            if (window.lucide) window.lucide.createIcons();
        }

        try {
            const pdfResult = await this.buildRosterPdfWorker(monthKey, customTemplate);
            await pdfResult.save();
            if (window.showToast) {
                window.showToast(`📥 ดาวน์โหลดไฟล์ '${pdfResult.fileName}' เรียบร้อยแล้ว`, "success");
            }
        } catch (err) {
            console.error("Download PDF Error:", err);
            if (window.showToast) {
                window.showToast(`เกิดข้อผิดพลาดในการดาวน์โหลด PDF: ${err.message}`, "error");
            } else {
                alert(`เกิดข้อผิดพลาด: ${err.message}`);
            }
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = originalText;
                if (window.lucide) window.lucide.createIcons();
            }
        }
    }

    async generateRosterPdfBlob(monthKey, customTemplate = null) {
        const pdfResult = await this.buildRosterPdfWorker(monthKey, customTemplate);
        const pdfBlob = await pdfResult.output('blob');
        return { fileName: pdfResult.fileName, blob: pdfBlob };
    }

    async uploadRosterToGoogleDrive() {
        const btn = document.getElementById("btn-roster-sync-drive");
        const originalText = btn ? btn.innerHTML : "";
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `<i data-lucide="loader-2" class="spin"></i> กำลังสร้าง PDF...`;
            if (window.lucide) window.lucide.createIcons();
        }

        try {
            const googleSync = window.posGoogleSync || (window.GooglePOSSync ? new GooglePOSSync() : null);
            if (!googleSync || !googleSync.isConfigured()) {
                throw new Error("ยังไม่ได้ตั้งค่า Google Apps Script Web App URL กรุณาไปที่เมนู 'ตั้งค่าระบบ' เพื่อตรวจสอบหรือระบุ URL สำหรับเชื่อมต่อ Google Drive");
            }

            const { fileName, blob } = await this.generateRosterPdfBlob(this.currentMonthKey);

            // Convert Blob to Base64
            const reader = new FileReader();
            const base64Promise = new Promise((resolve, reject) => {
                reader.onloadend = () => {
                    const base64Data = reader.result.split(',')[1];
                    resolve(base64Data);
                };
                reader.onerror = reject;
            });
            reader.readAsDataURL(blob);
            const base64Data = await base64Promise;

            const targetFolderId = "1eqyu3aYzGBQvE92GvHvxd-yXKWTsT-aI";

            if (btn) btn.innerHTML = `<i data-lucide="cloud-upload" class="spin"></i> กำลังบันทึก PDF ลง Drive...`;
            if (window.lucide) window.lucide.createIcons();

            // 1. Upload PDF
            await googleSync.sendToGoogle("SAVE_ROSTER_PDF", {
                fileName: fileName,
                base64Data: base64Data,
                mimeType: "application/pdf",
                folderId: targetFolderId
            });

            // 2. Upload Structured JSON Backup
            if (btn) btn.innerHTML = `<i data-lucide="database" class="spin"></i> กำลังสำรองข้อมูล JSON...`;
            if (window.lucide) window.lucide.createIcons();

            const backupData = {
                monthKey: this.currentMonthKey,
                savedAt: new Date().toISOString(),
                roster: this.store.getRoster(this.currentMonthKey),
                holidays: this.store.getHolidays(),
                symbols: this.store.getRosterSymbols(),
                staffList: this.store.getStaffList(),
                pdfTemplate: this.store.getRosterPdfTemplate(),
                version: "2.0"
            };

            const jsonFileName = `roster_backup_${this.currentMonthKey}.json`;
            await googleSync.sendToGoogle("SAVE_ROSTER_BACKUP_DRIVE", {
                monthKey: this.currentMonthKey,
                fileName: jsonFileName,
                jsonData: backupData,
                folderId: targetFolderId
            });

            if (window.showToast) {
                window.showToast(`💾 บันทึกสำเร็จ: อัปโหลดทั้งไฟล์ PDF ('${fileName}') และไฟล์ข้อมูลสำรอง ('${jsonFileName}') ลง Google Drive เรียบร้อยแล้ว!`, "success", 5000);
            } else {
                alert(`บันทึกทั้งไฟล์ PDF (${fileName}) และไฟล์ข้อมูลสำรอง (${jsonFileName}) ลง Google Drive สำเร็จแล้ว`);
            }
        } catch (err) {
            console.error("PDF / Drive Sync Error:", err);
            const errMsg = err.message || "";
            if (errMsg.includes("permission") || errMsg.includes("DriveApp") || errMsg.includes("auth/drive") || errMsg.includes("getRootFolder")) {
                const drivePermAlert = `⚠️ Google Apps Script ต้องการการยืนยันสิทธิ์เข้าถึง Google Drive:\n\n${errMsg}\n\n💡 วิธีแก้ไขง่ายๆ ใน 3 ขั้นตอน:\n1. เปิด Google Sheets ของร้าน > ไปที่เมนู 'ส่วนขยาย' (Extensions) > 'Apps Script'\n2. ที่แถบด้านบนของหน้า Apps Script ให้เลือกฟังก์ชัน 'authorizeDrive' จากเมนู Dropdown แล้วกดปุ่ม 'เรียกใช้' (Run)\n3. กด 'ตรวจสอบสิทธิ์' (Review permissions) > เลือกบัญชี Google ของคุณ > กด 'ขั้นสูง' (Advanced) > กด 'ไปยัง SMART POS (ไม่ปลอดภัย)' > กด 'อนุญาต' (Allow)\n\nเมื่อยืนยันสิทธิ์เรียบร้อยแล้ว จะสามารถกดบันทึกลง Google Drive ได้ทันทีครับ`;
                alert(drivePermAlert);
                if (window.showToast) {
                    window.showToast("กรุณายืนยันสิทธิ์ Google Drive ใน Apps Script โดยเลือกฟังก์ชัน 'authorizeDrive' แล้วกด Run", "warning", 10000);
                }
            } else if (errMsg.includes("SAVE_ROSTER_PDF") || errMsg.includes("SAVE_ROSTER_BACKUP_DRIVE") || errMsg.includes("ไม่พบคำสั่ง")) {
                const actionAlert = `⚠️ ระบบแจ้งเตือนจาก Google Apps Script:\n${errMsg}\n\n💡 สาเหตุ: Google Apps Script Web App ในระบบของคุณยังเป็นเวอร์ชันเก่าที่ยังไม่มีคำสั่งใหม่\n\n📌 วิธีแก้ไข:\n1. เปิดไฟล์ Google Sheets ของร้าน\n2. ไปที่เมนู 'ส่วนขยาย' (Extensions) > 'Apps Script'\n3. คัดลอกโค้ดจากไฟล์ Code.gs ทั้งหมดไปวางทับ\n4. กดปุ่ม 'การทำให้ใช้งานได้' (Deploy) > 'จัดการการทำให้ใช้งานได้' (Manage deployments) > กดไอคอนดินสอ 'แก้ไข' > เลือกเวอร์ชันเป็น 'เวอร์ชันใหม่' (New version) แล้วกดยืนยัน`;
                alert(actionAlert);
                if (window.showToast) {
                    window.showToast("กรุณา Deploy Code.gs เป็นเวอร์ชันใหม่ใน Apps Script เพื่อเปิดใช้คำสั่งใหม่", "warning", 8000);
                }
            } else {
                if (window.showToast) {
                    window.showToast(`เกิดข้อผิดพลาด: ${err.message}`, "error", 5000);
                } else {
                    alert(`เกิดข้อผิดพลาด: ${err.message}`);
                }
            }
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = originalText;
                if (window.lucide) window.lucide.createIcons();
            }
        }
    }

    async pullRosterFromGoogleDrive(monthKey = this.currentMonthKey) {
        const btn = document.getElementById("btn-roster-pull-drive");
        const originalText = btn ? btn.innerHTML : "";

        if (!confirm(`คุณต้องการดึงข้อมูลตารางงานรอบเดือน '${monthKey}' จาก Google Drive เพื่อนำมาแสดงผลและบันทึกลงในระบบหรือไม่?\n(ข้อมูลตารางงานปัจจุบันของเดือนนี้จะถูกแทนที่ด้วยข้อมูลจาก Drive)`)) {
            return;
        }

        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `<i data-lucide="loader-2" class="spin"></i> กำลังดึงข้อมูล...`;
            if (window.lucide) window.lucide.createIcons();
        }

        try {
            const googleSync = window.posGoogleSync || (window.GooglePOSSync ? new GooglePOSSync() : null);
            if (!googleSync || !googleSync.isConfigured()) {
                throw new Error("ยังไม่ได้ตั้งค่า Google Apps Script Web App URL กรุณาไปที่เมนู 'ตั้งค่าระบบ' เพื่อตรวจสอบหรือระบุ URL");
            }

            const targetFolderId = "1eqyu3aYzGBQvE92GvHvxd-yXKWTsT-aI";
            const jsonFileName = `roster_backup_${monthKey}.json`;

            const res = await googleSync.sendToGoogle("LOAD_ROSTER_BACKUP_DRIVE", {
                monthKey: monthKey,
                fileName: jsonFileName,
                folderId: targetFolderId
            });

            if (res.status !== "success" || !res.data) {
                throw new Error(res.message || "ไม่พบข้อมูลสำรองใน Google Drive");
            }

            const backup = res.data;

            // Restore roster cells & metadata
            if (backup.roster) {
                this.store.saveRosterMonth(monthKey, backup.roster);
            }

            // Restore symbols if present
            if (backup.symbols) {
                this.store.saveRosterSymbols(backup.symbols);
            }

            // Restore PDF template if present
            if (backup.pdfTemplate) {
                this.store.saveRosterPdfTemplate(backup.pdfTemplate);
            }

            // Restore holidays if present
            if (backup.holidays) {
                this.store.holidays = Object.assign(this.store.getHolidays(), backup.holidays);
                this.store.save();
            }

            // Re-render UI
            this.render();

            const savedDateStr = backup.savedAt ? new Date(backup.savedAt).toLocaleString('th-TH') : (res.updatedAt ? new Date(res.updatedAt).toLocaleString('th-TH') : "ล่าสุด");

            if (window.showToast) {
                window.showToast(`📥 ดึงและกู้คืนตารางงานรอบเดือน '${monthKey}' จาก Drive เรียบร้อยแล้ว! (บันทึกเมื่อ: ${savedDateStr})`, "success", 6000);
            } else {
                alert(`ดึงและกู้คืนตารางงานรอบเดือน '${monthKey}' จาก Drive เรียบร้อยแล้ว! (บันทึกเมื่อ: ${savedDateStr})`);
            }
        } catch (err) {
            console.error("Pull Roster Error:", err);
            if (window.showToast) {
                window.showToast(`เกิดข้อผิดพลาดในการดึงข้อมูล: ${err.message}`, "error", 6000);
            } else {
                alert(`เกิดข้อผิดพลาด: ${err.message}`);
            }
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = originalText;
                if (window.lucide) window.lucide.createIcons();
            }
        }
    }

    // =========================================================================
    // STAFF WORK, LEAVE, OT & PAYROLL SUMMARY METHODS
    // =========================================================================
    calculateStaffSummaryForPeriod(staff, activeRoster, monthInfo, period) {
        let startDay = 1;
        let endDay = monthInfo.daysInMonth;
        let periodLabel = "ทั้งเดือน";

        if (period === "1-15") {
            endDay = Math.min(15, monthInfo.daysInMonth);
            periodLabel = `งวดที่ 1 (วันที่ 1 - 15 ${monthInfo.thaiMonthName})`;
        } else if (period === "16-end") {
            startDay = 16;
            periodLabel = `งวดที่ 2 (วันที่ 16 - ${monthInfo.daysInMonth} ${monthInfo.thaiMonthName})`;
        } else {
            periodLabel = `ทั้งเดือน (${monthInfo.thaiMonthName} ${monthInfo.year + 543})`;
        }

        let workDays = 0;
        let workHours = 0;
        let offDays = 0;
        let vDays = 0;
        let coDays = 0;
        let sDays = 0;
        let phDays = 0;
        let woDays = 0;
        let standardWoDays = 0;
        let customWoDeduction = 0;
        let leaveExtraDays = 0;
        let otHours = 0;
        let otPay = 0;
        let customFixedPay = 0;

        const staffCells = (activeRoster.cells && activeRoster.cells[staff.id]) || {};
        const otMetaMap = activeRoster.otMeta || {};

        const isFullTime = (staff.position || "").toLowerCase().includes("full-time");
        const isShiftHourly = staff.wageType === "shift_hourly" || (staff.position || "").toLowerCase().includes("part-time");
        const hourlyWage = parseFloat(staff.hourlyWage) || (isShiftHourly ? 30 : (isFullTime ? Math.round((parseFloat(staff.monthlySalary) || 16000) / 30 / 10) : 50));
        const dailyHours = parseFloat(staff.dailyHours) || 10;
        const standardDays = parseFloat(staff.standardDays) || 26;
        const shiftDailyWage = hourlyWage * dailyHours;
        const standardMonthlyBase = isShiftHourly ? (standardDays * shiftDailyWage) : (parseFloat(staff.monthlySalary) || 16000);

        const symbols = this.store.getRosterSymbols();

        for (let d = startDay; d <= endDay; d++) {
            const rawVal = staffCells[d];
            if (rawVal === undefined || rawVal === null) continue;
            const val = String(rawVal).trim();
            if (!val) continue;

            const cellKey = `${staff.id}_${d}`;
            const meta = otMetaMap[cellKey];

            // Robust symbol definition lookup (case-insensitive)
            let symDef = symbols[val] || symbols[val.toUpperCase()];
            if (!symDef) {
                const foundKey = Object.keys(symbols).find(k => k.toLowerCase() === val.toLowerCase());
                if (foundKey) symDef = symbols[foundKey];
            }

            // Detect if this shift/OT/leave is a flat fixed cash amount
            const metaIsFixed = !!(meta && (meta.payMode === "fixed" || (meta.amount && parseFloat(meta.amount) !== 0) || (typeof meta.multiplier === "string" && meta.multiplier.includes("฿"))));
            const symIsFixed = !!(symDef && (symDef.payMode === "fixed" || parseFloat(symDef.amount) !== 0 || (symDef.multiplier && parseFloat(symDef.multiplier) > 10)));
            const isFixed = metaIsFixed || symIsFixed;

            let fixedAmount = 0;
            if (meta && meta.amount && parseFloat(meta.amount) !== 0) {
                fixedAmount = parseFloat(meta.amount);
            } else if (symDef && symDef.amount && parseFloat(symDef.amount) !== 0) {
                fixedAmount = parseFloat(symDef.amount);
            } else if (symDef && symDef.multiplier && parseFloat(symDef.multiplier) > 10) {
                fixedAmount = parseFloat(symDef.multiplier);
            } else if (meta && typeof meta.multiplier === "string" && meta.multiplier.includes("฿")) {
                fixedAmount = parseFloat(meta.multiplier.replace(/[^\d.-]/g, "")) || 0;
            }

            // Determine shift type
            const sType = symDef ? (symDef.type || "work") : (val.toUpperCase().startsWith("OT") ? "ot" : (val.toLowerCase() === "off" || val.toUpperCase() === "CD" ? "off" : (["V", "CO", "S", "PH"].includes(val.toUpperCase()) ? "leave" : (val.toUpperCase().startsWith("W/O") || val.toLowerCase() === "w/o" ? "unpaid" : "work"))));
            const sHrs = (symDef && symDef.hrs !== undefined && !isNaN(parseFloat(symDef.hrs))) ? parseFloat(symDef.hrs) : ((meta && meta.hours !== undefined) ? parseFloat(meta.hours) : (sType === "work" ? dailyHours : (sType === "ot" ? 2 : 0)));
            const sMult = (symDef && symDef.multiplier !== undefined && !isNaN(parseFloat(symDef.multiplier)) && parseFloat(symDef.multiplier) <= 10) ? parseFloat(symDef.multiplier) : 1.0;

            if (sType === "work") {
                workDays += 1;
                workHours += sHrs;
                if (isFixed && fixedAmount !== 0) {
                    customFixedPay += fixedAmount;
                }
            } else if (sType === "ot") {
                workDays += 1;
                if (isFixed && fixedAmount !== 0) {
                    otHours += sHrs;
                    otPay += Math.abs(fixedAmount);
                } else {
                    let cellOtHours = (meta && meta.hours !== undefined && !isNaN(parseFloat(meta.hours))) ? parseFloat(meta.hours) : (sHrs || 2);
                    let rawMult = meta && meta.multiplier;
                    let cellOtMult = (rawMult !== undefined && !isNaN(parseFloat(rawMult)) && parseFloat(rawMult) <= 10) ? parseFloat(rawMult) : (sMult || 1.2);
                    otHours += cellOtHours;
                    otPay += (cellOtHours * hourlyWage * cellOtMult);
                }
            } else if (sType === "fixed_pay") {
                workDays += 1;
                workHours += sHrs;
                if (fixedAmount !== 0) {
                    customFixedPay += fixedAmount;
                }
            } else if (sType === "off") {
                offDays += 1;
            } else if (sType === "leave" || sType === "unpaid" || sType === "deduction") {
                const lType = (symDef?.leaveType || val).toUpperCase();
                if (sType === "unpaid" || sType === "deduction" || lType === "WO" || val.toLowerCase() === "w/o") {
                    woDays += 1;
                } else if (lType === "V" || val === "V") {
                    vDays += 1;
                } else if (lType === "CO" || val === "CO") {
                    coDays += 1;
                } else if (lType === "S" || val === "S") {
                    sDays += 1;
                } else if (lType === "PH" || val === "PH") {
                    phDays += 1;
                } else {
                    vDays += 1;
                }

                // Apply configured Leave Wage Rule (salary / 30 daily rate)
                const leaveRule = (this.store && this.store.getLeaveRuleForCode)
                    ? this.store.getLeaveRuleForCode(val, symDef)
                    : null;

                if (leaveRule) {
                    const isFixedSalaryBase = isFullTime || isShiftHourly;
                    if (leaveRule.payAction === "pay") {
                        const mult = leaveRule.paySubMode === "multiply" ? (parseFloat(leaveRule.payMultiplier) || 1.0) : 1.0;
                        if (isFixedSalaryBase) {
                            if (mult !== 1.0) leaveExtraDays += (mult - 1.0);
                        } else {
                            leaveExtraDays += mult;
                        }
                    } else if (leaveRule.payAction === "no_pay") {
                        if (isFixedSalaryBase) {
                            standardWoDays += 1;
                        }
                    } else if (leaveRule.payAction === "deduct") {
                        if (leaveRule.deductSubMode === "fixed") {
                            customWoDeduction += Math.abs(parseFloat(leaveRule.deductAmount) || 0);
                        } else {
                            standardWoDays += 1;
                        }
                    }
                } else if (sType === "unpaid" || sType === "deduction") {
                    if (isFixed && fixedAmount !== 0) {
                        customWoDeduction += Math.abs(fixedAmount);
                    } else {
                        standardWoDays += 1;
                    }
                }
            } else if (!isNaN(val) && parseFloat(val) > 0) {
                const numericHrs = parseFloat(val);
                workDays += 1;
                workHours += numericHrs;
                if (numericHrs > dailyHours) {
                    const extraOt = numericHrs - dailyHours;
                    otHours += extraOt;
                    otPay += (extraOt * hourlyWage * 1.2);
                }
            } else {
                workDays += 1;
                workHours += dailyHours;
            }
        }

        let basePay = 0;
        let posAllowance = 0;
        let specAllowance = 0;
        const rawPosAllow = parseFloat(staff.positionAllowance) || parseFloat(staff.allowancePosition) || 0;
        const rawSpecAllow = parseFloat(staff.specialAllowance) || parseFloat(staff.allowanceTransport) || 0;

        if (isShiftHourly) {
            basePay = period === "full" ? standardMonthlyBase : (standardMonthlyBase / 2);
            posAllowance = period === "full" ? rawPosAllow : (rawPosAllow / 2);
            specAllowance = period === "full" ? rawSpecAllow : (rawSpecAllow / 2);
        } else if (isFullTime) {
            basePay = period === "full" ? (parseFloat(staff.monthlySalary) || 0) : ((parseFloat(staff.monthlySalary) || 0) / 2);
            posAllowance = period === "full" ? rawPosAllow : (rawPosAllow / 2);
            specAllowance = period === "full" ? rawSpecAllow : (rawSpecAllow / 2);
        } else {
            basePay = workHours * hourlyWage;
            posAllowance = period === "full" ? rawPosAllow : (rawPosAllow / 2);
            specAllowance = period === "full" ? rawSpecAllow : (rawSpecAllow / 2);
        }

        const dailyRate = isShiftHourly ? shiftDailyWage : (isFullTime ? ((parseFloat(staff.monthlySalary) || 16000) / 30) : (hourlyWage * 10));
        const leaveExtraPay = leaveExtraDays * dailyRate;
        const totalAllowances = posAllowance + specAllowance + customFixedPay + (leaveExtraPay > 0 ? leaveExtraPay : 0);
        const woDeductionStandard = standardWoDays * dailyRate;
        const woDeduction = woDeductionStandard + customWoDeduction + (leaveExtraPay < 0 ? Math.abs(leaveExtraPay) : 0);
        const netPay = Math.max(0, basePay + otPay + totalAllowances - woDeduction);

        return {
            period,
            periodLabel,
            startDay,
            endDay,
            workDays,
            workHours,
            dailyWage: Math.round(dailyRate * 100) / 100,
            offDays,
            vDays,
            coDays,
            sDays,
            phDays,
            woDays,
            standardWoDays,
            woDeductionStandard: Math.round(woDeductionStandard * 100) / 100,
            woDeductionCustom: Math.round(customWoDeduction * 100) / 100,
            otHours,
            otPay: Math.round(otPay * 100) / 100,
            basePay: Math.round(basePay * 100) / 100,
            posAllowance,
            specAllowance,
            customFixedPay: Math.round(customFixedPay * 100) / 100,
            totalAllowances: Math.round(totalAllowances * 100) / 100,
            woDeduction: Math.round(woDeduction * 100) / 100,
            netPay: Math.round(netPay * 100) / 100
        };
    }

    renderPayrollSummary() {
        const monthInfo = this.getMonthInfo(this.currentMonthKey);
        const staffList = this.store.getStaffList();
        const activeRoster = this.store.getRoster(this.currentMonthKey);
        this.renderPayrollSummarySection(monthInfo, staffList, activeRoster);
    }

    renderPayrollSummarySection(monthInfo, staffList, activeRoster) {
        const container = document.getElementById("roster-payroll-summary-container");
        if (!container) return;

        const period = this.currentSummaryPeriod || "1-15";
        
        document.querySelectorAll(".roster-summary-period-btn").forEach(btn => {
            if (btn.getAttribute("data-period") === period) {
                btn.classList.add("active");
            } else {
                btn.classList.remove("active");
            }
        });

        const payments = this.store.getPayrollPayments(this.currentMonthKey, period);

        let totalNetAllStaff = 0;
        let totalPaidStaff = 0;

        const staffSummaries = staffList.map(staff => {
            const summary = this.calculateStaffSummaryForPeriod(staff, activeRoster, monthInfo, period);
            const payment = payments[staff.id] || null;
            const isPaid = !!(payment && payment.paid);
            if (isPaid) totalPaidStaff += 1;
            totalNetAllStaff += summary.netPay;
            return { staff, summary, payment, isPaid };
        });

        const fullTimeCount = staffList.filter(s => (s.position || "").toLowerCase().includes("full-time") || !(s.position || "").toLowerCase().includes("part-time")).length;
        const partTimeCount = staffList.length - fullTimeCount;
        const paidPercent = staffList.length > 0 ? Math.round((totalPaidStaff / staffList.length) * 100) : 0;
        const avgNet = staffList.length > 0 ? Math.round(totalNetAllStaff / staffList.length) : 0;

        let periodLabelFull = "";
        let periodPill = "";
        if (period === "1-15") {
            periodLabelFull = `งวดที่ 1 (วันที่ 1 - 15 ${monthInfo.thaiMonthName})`;
            periodPill = "ครึ่งเดือนแรก";
        } else if (period === "16-end") {
            periodLabelFull = `งวดที่ 2 (วันที่ 16 - ${monthInfo.daysInMonth} ${monthInfo.thaiMonthName})`;
            periodPill = "ครึ่งเดือนหลัง";
        } else {
            periodLabelFull = `ทั้งเดือน (${monthInfo.thaiMonthName} ${monthInfo.year + 543})`;
            periodPill = "เต็มเดือน";
        }

        let html = `
            <div class="roster-payroll-kpi-grid">
                <!-- Card 1: Period -->
                <div class="payroll-kpi-card">
                    <div class="kpi-card-header">
                        <div class="kpi-icon-bubble bg-blue-light text-primary-kpi">
                            <i data-lucide="calendar"></i>
                        </div>
                        <span class="kpi-badge badge-blue">${periodPill}</span>
                    </div>
                    <div class="kpi-card-body">
                        <div class="kpi-label">รอบคำนวณที่เลือก</div>
                        <div class="kpi-value" title="${periodLabelFull}">${periodLabelFull}</div>
                    </div>
                    <div class="kpi-footer-text">
                        <span>เดือน ${monthInfo.thaiMonthName} ${monthInfo.year + 543}</span>
                    </div>
                </div>

                <!-- Card 2: Staff Count -->
                <div class="payroll-kpi-card">
                    <div class="kpi-card-header">
                        <div class="kpi-icon-bubble bg-purple-light text-purple-kpi">
                            <i data-lucide="users"></i>
                        </div>
                        <span class="kpi-badge badge-purple">${staffList.length} คน</span>
                    </div>
                    <div class="kpi-card-body">
                        <div class="kpi-label">จำนวนพนักงานทั้งหมด</div>
                        <div class="kpi-value"><span class="kpi-num">${staffList.length}</span> <span class="kpi-unit">คน</span></div>
                    </div>
                    <div class="kpi-footer-text">
                        <span>ประจำ ${fullTimeCount} คน • พาร์ทไทม์ ${partTimeCount} คน</span>
                    </div>
                </div>

                <!-- Card 3: Payment Status -->
                <div class="payroll-kpi-card ${totalPaidStaff === staffList.length && staffList.length > 0 ? 'status-all-paid' : 'status-pending'}">
                    <div class="kpi-card-header">
                        <div class="kpi-icon-bubble ${totalPaidStaff === staffList.length && staffList.length > 0 ? 'bg-emerald-light text-emerald-kpi' : 'bg-amber-light text-amber-kpi'}">
                            <i data-lucide="${totalPaidStaff === staffList.length && staffList.length > 0 ? 'check-circle-2' : 'clock'}"></i>
                        </div>
                        <span class="kpi-badge ${totalPaidStaff === staffList.length && staffList.length > 0 ? 'badge-emerald' : 'badge-amber'}">
                            ${totalPaidStaff === staffList.length && staffList.length > 0 ? '✓ ชำระครบแล้ว' : `รอชำระ ${staffList.length - totalPaidStaff} คน`}
                        </span>
                    </div>
                    <div class="kpi-card-body">
                        <div class="kpi-label">สถานะการจ่ายเงิน</div>
                        <div class="kpi-value">
                            <span class="kpi-num">${totalPaidStaff}</span><span class="kpi-slash">/</span><span class="kpi-denom">${staffList.length}</span>
                            <span class="kpi-unit">คน (${paidPercent}%)</span>
                        </div>
                    </div>
                    <div class="kpi-progress-bar-wrapper">
                        <div class="kpi-progress-bar" style="width: ${paidPercent}%;"></div>
                    </div>
                </div>

                <!-- Card 4: Grand Total Net Amount -->
                <div class="payroll-kpi-card kpi-card-total-grand">
                    <div class="kpi-card-header">
                        <div class="kpi-icon-bubble bg-emerald-solid text-white-kpi">
                            <i data-lucide="wallet"></i>
                        </div>
                        <span class="kpi-badge badge-grand">ยอดจ่ายสุทธิ</span>
                    </div>
                    <div class="kpi-card-body">
                        <div class="kpi-label" style="color: #166534;">ยอดรวมที่ต้องจ่ายสุทธิทั้งหมด</div>
                        <div class="kpi-value-grand">฿${totalNetAllStaff.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                    </div>
                    <div class="kpi-footer-text text-emerald-dark font-semibold">
                        <span>เฉลี่ย ฿${avgNet.toLocaleString()} / คน</span>
                    </div>
                </div>
            </div>

            <div class="roster-payroll-table-wrapper table-responsive">
                <table class="roster-payroll-table">
                    <thead>
                        <tr>
                            <th style="min-width: 190px;">พนักงาน</th>
                            <th style="min-width: 100px;">เข้างาน (วัน/ชม.)</th>
                            <th style="min-width: 70px;">วันหยุด (off)</th>
                            <th style="min-width: 110px;">การลา (V/CO/S/PH)</th>
                            <th style="min-width: 85px;">ลาไม่รับเงิน (w/o)</th>
                            <th style="min-width: 100px;">OT (ชม. + บาท)</th>
                            <th style="min-width: 125px;">เงินเดือน</th>
                            <th style="min-width: 80px;">หักเงิน</th>
                            <th style="min-width: 110px;">ยอดสุทธิที่ต้องจ่าย</th>
                            <th style="min-width: 190px;">สแกนจ่าย & สลิปบันทึก Drive</th>
                        </tr>
                    </thead>
                    <tbody>
        `;

        staffSummaries.forEach(({ staff, summary, payment, isPaid }) => {
            const hasSlip = !!(payment && payment.slipImage);
            const isFullTime = (staff.position || "").toLowerCase().includes("full-time");
            const totalSalary = summary.basePay + summary.totalAllowances;

            html += `
                <tr data-staff-id="${staff.id}">
                    <td class="staff-info-cell" style="text-align: left; padding: 8px 10px;">
                        <div style="display: flex; align-items: center; gap: 0.65rem;">
                            <div class="staff-avatar-circle">${(staff.nickname || staff.fullName || 'P').charAt(0)}</div>
                            <div style="min-width: 0;">
                                <div class="staff-name-title font-bold" style="color: #0f172a; font-size: 0.88rem; display: flex; align-items: center; gap: 0.35rem; flex-wrap: wrap;">
                                    <span>${staff.fullName}</span>
                                    <span class="staff-nickname-badge font-semibold" style="color: #0284c7; background: #e0f2fe; padding: 1px 6px; border-radius: 4px; font-size: 0.74rem;">${staff.nickname || '-'}</span>
                                </div>
                                <div class="text-xs text-muted mt-0.5" style="display: flex; gap: 4px; align-items: center; flex-wrap: wrap;">
                                    <span class="badge ${isFullTime ? 'badge-primary' : 'badge-secondary'}" style="font-size: 0.68rem; padding: 0.1rem 0.35rem;">${staff.position || 'Full-time'}</span>
                                    <span class="text-muted" style="font-size: 0.72rem;">${staff.bankName || ''} (${staff.bankAccount || '-'})</span>
                                </div>
                            </div>
                        </div>
                    </td>
                    <td>
                        <span class="badge-work-hours font-bold" style="background: #e0f2fe; color: #0369a1; padding: 3px 7px; border-radius: 6px; display: inline-block;">${summary.workDays} วัน (${summary.workHours} ชม.)</span>
                    </td>
                    <td>
                        <span class="badge-off-days font-bold" style="background: #fee2e2; color: #be123c; padding: 2px 6px; border-radius: 4px; display: inline-block;">${summary.offDays} วัน</span>
                    </td>
                    <td>
                        <div class="leave-badges-4lines">
                            <div class="leave-line-item ${summary.vDays > 0 ? 'has-leave' : ''}">
                                <span class="text-primary font-semibold">V (พักร้อน):</span> <span>${summary.vDays} วัน</span>
                            </div>
                            <div class="leave-line-item ${summary.coDays > 0 ? 'has-leave' : ''}">
                                <span class="text-indigo font-semibold">CO (ลากิจ):</span> <span>${summary.coDays} วัน</span>
                            </div>
                            <div class="leave-line-item ${summary.sDays > 0 ? 'has-leave' : ''}">
                                <span class="text-info font-semibold">S (ลาป่วย):</span> <span>${summary.sDays} วัน</span>
                            </div>
                            <div class="leave-line-item ${summary.phDays > 0 ? 'has-leave' : ''}">
                                <span class="text-danger font-semibold">PH (ประเพณี):</span> <span>${summary.phDays} วัน</span>
                            </div>
                        </div>
                    </td>
                    <td>
                        ${summary.woDays > 0 ? `<span class="badge badge-danger font-bold" style="background: #be123c; color: #fff; padding: 2px 6px; border-radius: 4px;">${summary.woDays} วัน</span>` : `<span class="text-muted">-</span>`}
                    </td>
                    <td>
                        ${summary.otHours > 0 ? `
                            <span class="badge-ot-summary font-bold" style="background: #fdf2f8; color: #db2777; padding: 1px 5px; border-radius: 4px;">+${summary.otHours} ชม.</span>
                            <div class="text-xs font-semibold text-pink mt-0.5">฿${summary.otPay.toLocaleString()}</div>
                        ` : `<span class="text-muted">-</span>`}
                    </td>
                    <td>
                        <div class="salary-consolidated-cell">
                            <div class="salary-main-amount">฿${totalSalary.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                            <div class="salary-breakdown-sub">
                                <span>ฐาน ฿${summary.basePay.toLocaleString()}</span>
                                ${summary.totalAllowances > 0 ? `<span class="text-success font-semibold"> + พิเศษ ฿${summary.totalAllowances.toLocaleString()}</span>` : ''}
                            </div>
                        </div>
                    </td>
                    <td>
                        ${summary.woDeduction > 0 ? `<span class="text-danger font-bold">-฿${summary.woDeduction.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>` : `<span class="text-muted">-</span>`}
                    </td>
                    <td>
                        <div class="badge-net-pay font-extrabold" style="color: #15803d; font-size: 0.95rem;">฿${summary.netPay.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                    </td>
                    <td>
                        <div style="display: flex; flex-direction: column; gap: 0.35rem; align-items: center;">
                            <div style="display: flex; gap: 0.35rem; align-items: center; width: 100%; justify-content: center; flex-wrap: wrap;">
                                <button class="btn btn-xs btn-primary btn-scan-payout-qr" 
                                        data-staff-id="${staff.id}" 
                                        data-net-amount="${summary.netPay}"
                                        title="สร้าง QR Code PromptPay สำหรับสแกนจ่าย">
                                    <i data-lucide="qr-code"></i> สแกนจ่าย
                                </button>
                                
                                ${hasSlip ? `
                                    <button class="btn btn-xs btn-outline-info btn-preview-slip" 
                                            data-staff-id="${staff.id}" 
                                            title="ดูรูปสลิปที่แนบไว้">
                                        <i data-lucide="eye"></i> ดูสลิป
                                    </button>
                                    <button class="btn btn-xs btn-outline-secondary btn-upload-slip" 
                                            data-staff-id="${staff.id}" 
                                            data-net-amount="${summary.netPay}"
                                            title="อัปโหลดสลิปใหม่">
                                        <i data-lucide="upload-cloud"></i>
                                    </button>
                                ` : `
                                    <button class="btn btn-xs btn-success btn-upload-slip" 
                                            data-staff-id="${staff.id}" 
                                            data-net-amount="${summary.netPay}"
                                            title="แนบรูปสลิปโอนเงิน & บันทึกลง Google Drive">
                                        <i data-lucide="upload-cloud"></i> แนบสลิป
                                    </button>
                                `}

                                ${isPaid ? `
                                    <button class="btn btn-xs btn-outline-danger btn-unmark-payroll-paid" 
                                            data-staff-id="${staff.id}" 
                                            title="คลิกเพื่อยกเลิกสถานะชำระเงิน">
                                        <i data-lucide="rotate-ccw"></i> ยกเลิก
                                    </button>
                                ` : `
                                    <button class="btn btn-xs btn-outline-success btn-mark-payroll-paid" 
                                            data-staff-id="${staff.id}" 
                                            data-net-amount="${summary.netPay}" 
                                            title="คลิกเพื่อทำเครื่องหมายว่าชำระแล้ว (ไม่ต้องแนบสลิป)">
                                        <i data-lucide="check-circle-2"></i> ชำระแล้ว
                                    </button>
                                `}
                            </div>

                            <div>
                                ${isPaid ? `
                                    <span class="payout-status-badge paid" style="font-size: 0.72rem; color: #15803d; font-weight: 600;">
                                        <i data-lucide="check-circle" style="width: 12px; height: 12px; display: inline; vertical-align: -2px;"></i> ${hasSlip ? (payment.driveSynced ? 'โอนชำระแล้ว (Drive ✓)' : 'โอนชำระแล้ว') : 'ชำระแล้ว'}
                                    </span>
                                ` : `
                                    <span class="payout-status-badge pending" style="font-size: 0.72rem; color: #b45309; font-weight: 600;">
                                        <i data-lucide="clock" style="width: 12px; height: 12px; display: inline; vertical-align: -2px;"></i> รอชำระ
                                    </span>
                                `}
                            </div>
                        </div>
                    </td>
                </tr>
            `;
        });

        html += `
                    </tbody>
                </table>
            </div>
        `;

        container.innerHTML = html;
        this.bindPayrollSummaryEvents();
        if (window.lucide) window.lucide.createIcons();
    }

    bindPayrollSummaryEvents() {
        document.querySelectorAll(".roster-summary-period-btn").forEach(btn => {
            btn.onclick = () => {
                document.querySelectorAll(".roster-summary-period-btn").forEach(b => b.classList.remove("active"));
                btn.classList.add("active");
                this.currentSummaryPeriod = btn.getAttribute("data-period");
                const monthInfo = this.getMonthInfo(this.currentMonthKey);
                const staffList = this.store.getStaffList();
                const activeRoster = this.store.getRoster(this.currentMonthKey);
                this.renderPayrollSummarySection(monthInfo, staffList, activeRoster);
            };
        });

        const btnPrintPayroll = document.getElementById("btn-roster-print-payroll");
        if (btnPrintPayroll) {
            btnPrintPayroll.onclick = () => {
                this.printPayrollSummary(this.currentMonthKey, this.currentSummaryPeriod);
            };
        }

        document.querySelectorAll(".btn-scan-payout-qr").forEach(btn => {
            btn.onclick = () => {
                const staffId = btn.getAttribute("data-staff-id");
                const netAmount = parseFloat(btn.getAttribute("data-net-amount")) || 0;
                if (window.staffManager) {
                    window.staffManager.openPayoutQRModal(staffId, this.currentMonthKey, this.currentSummaryPeriod, netAmount);
                }
            };
        });

        document.querySelectorAll(".btn-upload-slip").forEach(btn => {
            btn.onclick = () => {
                const staffId = btn.getAttribute("data-staff-id");
                const netAmount = parseFloat(btn.getAttribute("data-net-amount")) || 0;
                this.openUploadSlipModal(staffId, this.currentMonthKey, this.currentSummaryPeriod, netAmount);
            };
        });

        document.querySelectorAll(".btn-preview-slip").forEach(btn => {
            btn.onclick = () => {
                const staffId = btn.getAttribute("data-staff-id");
                this.openPreviewSlipModal(staffId, this.currentMonthKey, this.currentSummaryPeriod);
            };
        });

        document.querySelectorAll(".btn-mark-payroll-paid").forEach(btn => {
            btn.onclick = () => {
                const staffId = btn.getAttribute("data-staff-id");
                const netAmount = parseFloat(btn.getAttribute("data-net-amount")) || 0;
                this.markStaffAsPaid(staffId, netAmount);
            };
        });

        document.querySelectorAll(".btn-unmark-payroll-paid").forEach(btn => {
            btn.onclick = () => {
                const staffId = btn.getAttribute("data-staff-id");
                if (confirm("ต้องการยกเลิกสถานะการชำระเงินของพนักงานคนนี้หรือไม่?")) {
                    this.unmarkStaffAsPaid(staffId);
                }
            };
        });

        // Shortcut button in PromptPay QR modal to mark as paid directly
        const btnQRMarkPaid = document.getElementById("btn-payout-qr-mark-paid");
        if (btnQRMarkPaid) {
            btnQRMarkPaid.onclick = () => {
                const modalQR = document.getElementById("modal-staff-payout-qr");
                let staffId = modalQR?.getAttribute("data-staff-id");
                let netAmount = parseFloat(modalQR?.getAttribute("data-net-amount"));
                if (!staffId) {
                    const staffNameEl = document.getElementById("payout-staff-name");
                    const staff = this.store.getStaffList().find(s => s.fullName === staffNameEl?.textContent);
                    if (staff) staffId = staff.id;
                }
                if (staffId) {
                    if (isNaN(netAmount) || netAmount <= 0) {
                        const staff = this.store.getStaff(staffId);
                        const monthInfo = this.getMonthInfo(this.currentMonthKey);
                        const activeRoster = this.store.getRoster(this.currentMonthKey);
                        const period = this.currentSummaryPeriod || "1-15";
                        const summary = this.calculateStaffSummaryForPeriod(staff, activeRoster, monthInfo, period);
                        netAmount = summary.netPay;
                    }
                    this.markStaffAsPaid(staffId, netAmount);
                }
                if (modalQR) modalQR.classList.add("hidden");
            };
        }

        // Shortcut button in PromptPay QR modal to open upload slip modal directly
        const btnGotoUploadFromQR = document.getElementById("btn-payout-qr-goto-upload");
        if (btnGotoUploadFromQR) {
            btnGotoUploadFromQR.onclick = () => {
                const modalQR = document.getElementById("modal-staff-payout-qr");
                let staffId = modalQR?.getAttribute("data-staff-id");
                let netAmount = parseFloat(modalQR?.getAttribute("data-net-amount"));
                if (!staffId) {
                    const staffNameEl = document.getElementById("payout-staff-name");
                    const staff = this.store.getStaffList().find(s => s.fullName === staffNameEl?.textContent);
                    if (staff) staffId = staff.id;
                }
                if (modalQR) modalQR.classList.add("hidden");
                if (staffId) {
                    if (isNaN(netAmount) || netAmount <= 0) {
                        const staff = this.store.getStaff(staffId);
                        const monthInfo = this.getMonthInfo(this.currentMonthKey);
                        const activeRoster = this.store.getRoster(this.currentMonthKey);
                        const summary = this.calculateStaffSummaryForPeriod(staff, activeRoster, monthInfo, this.currentSummaryPeriod);
                        netAmount = summary.netPay;
                    }
                    this.openUploadSlipModal(staffId, this.currentMonthKey, this.currentSummaryPeriod, netAmount);
                }
            };
        }
    }

    getPayrollAccountingUniqueId(monthKey, period, staffId) {
        const cleanPeriod = String(period || "1-15").replace(/[^a-zA-Z0-9_-]/g, "_");
        return `PAY_${monthKey}_${cleanPeriod}_${staffId}`;
    }

    syncPayrollToAccountingLedger(staff, monthKey, period, netAmount, options = {}) {
        if (!staff || !this.store || typeof this.store.saveAccountingEntry !== "function") return null;
        const uniqueId = this.getPayrollAccountingUniqueId(monthKey, period, staff.id);
        const now = new Date();
        const yyyy = now.getFullYear();
        const mm = String(now.getMonth() + 1).padStart(2, "0");
        const dd = String(now.getDate()).padStart(2, "0");
        const rawDate = `${yyyy}-${mm}-${dd}`;
        const thaiDate = `${dd}/${mm}/${yyyy + 543}`;
        const timeStr = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}`;

        const periodLabel = period === "1-15" ? "งวด 1 (1-15)" : (period === "16-end" ? "งวด 2 (16-สิ้นเดือน)" : "ทั้งเดือน");
        const staffCode = String(staff.id || "0").replace(/^staff_/, "");
        const docNumber = `PAY-${String(monthKey || "").replace("-", "")}-${period === "1-15" ? "P1" : (period === "16-end" ? "P2" : "ALL")}-${staffCode}`;

        // Resolve shop bank account used for outgoing transfers
        const shopAccounts = (typeof this.store.getShopBankAccounts === "function")
            ? this.store.getShopBankAccounts()
            : (this.store.shopBankAccounts || []);
        const defaultShopAcc = shopAccounts.find(a => a.isDefaultDestination || (a.accountName && a.accountName.includes("MAKE"))) || shopAccounts[0] || {
            accountName: "MAKE by Kbank",
            bankName: "กสิกร",
            accountNumber: "186-1-35369-5"
        };

        const staffDestInfo = [staff.bankName, staff.bankAccountName || staff.fullName].filter(Boolean).join(" - ");
        const staffDestAcc = staff.bankAccount || staff.promptPay || "";
        const noteParts = [`รอบ ${monthKey} (${periodLabel})`];
        if (staffDestInfo || staffDestAcc) {
            noteParts.push(`โอนเข้า: ${staffDestInfo} ${staffDestAcc}`.trim());
        }
        if (options.note) {
            noteParts.push(options.note);
        }

        const amountNum = Number(netAmount || 0);
        const entry = {
            id: uniqueId,
            uniqueId: uniqueId,
            date: thaiDate,
            rawDate: rawDate,
            time: timeStr,
            docNumber: docNumber,
            title: `เงินเดือนพนักงาน: ${staff.fullName}${staff.nickname ? ` (${staff.nickname})` : ""} [${periodLabel}]`,
            category: "รายจ่าย",
            type: "เงินโอน",
            accountName: defaultShopAcc.accountName || "MAKE by Kbank",
            bankName: defaultShopAcc.bankName || "กสิกร",
            accountNumber: defaultShopAcc.accountNumber || "186-1-35369-5",
            destinationAccount: staff.bankAccountName || staff.fullName || "",
            destinationAccountNumber: staffDestAcc,
            cashAmount: 0,
            transferAmount: amountNum,
            creditAmount: 0,
            totalAmount: amountNum,
            notes: noteParts.join(" | "),
            username: (this.store.currentUser && this.store.currentUser.name) ? this.store.currentUser.name : "Owner",
            imageData: options.slipImage || "",
            imageFileUrl: options.driveUrl || "",
            hasImage: Boolean(options.slipImage || options.driveUrl),
            recordedAt: now.toISOString(),
            googleSynced: Boolean(options.googleSynced)
        };

        this.store.saveAccountingEntry(entry);
        if (window.accountingLedger) {
            if (typeof window.accountingLedger.renderStats === "function") window.accountingLedger.renderStats();
            if (typeof window.accountingLedger.renderHistoryTable === "function") window.accountingLedger.renderHistoryTable();
        }
        return entry;
    }

    markStaffAsPaid(staffId, netAmount) {
        const staff = this.store.getStaff(staffId);
        const period = this.currentSummaryPeriod || "1-15";
        const paymentData = {
            paid: true,
            paidAt: new Date().toISOString(),
            netAmount: netAmount,
            note: "ทำเครื่องหมายชำระแล้วโดยตรง",
            driveSynced: false
        };
        this.store.savePayrollPayment(this.currentMonthKey, period, staffId, paymentData);
        const accEntry = this.syncPayrollToAccountingLedger(staff, this.currentMonthKey, period, netAmount, {
            note: paymentData.note
        });
        this.renderPayrollSummary();
        if (window.showToast) {
            window.showToast(`✅ บันทึกชำระเงินเดือนของ ${staff ? staff.fullName : ''} และลงสมุดบัญชีเรียบร้อยแล้ว`, "success");
        } else if (window.toast && window.toast.success) {
            window.toast.success(`บันทึกชำระเงินของ ${staff ? staff.fullName : ''} เรียบร้อยแล้ว`);
        }

        // Non-blocking background sync to Google Sheets ("รายการบัญชี")
        const googleSync = window.posGoogleSync || window.googlePOSSync;
        if (accEntry && googleSync && typeof googleSync.isConfigured === "function" && googleSync.isConfigured()) {
            googleSync.syncAccountingEntry(accEntry).then((res) => {
                if (res && res.status === "success") {
                    accEntry.googleSynced = true;
                    this.store.saveAccountingEntry(accEntry);
                }
            }).catch(() => {});
        }
    }

    unmarkStaffAsPaid(staffId) {
        const staff = this.store.getStaff(staffId);
        const period = this.currentSummaryPeriod || "1-15";
        const uniqueId = this.getPayrollAccountingUniqueId(this.currentMonthKey, period, staffId);
        this.store.deletePayrollPayment(this.currentMonthKey, period, staffId);
        if (typeof this.store.deleteAccountingEntry === "function") {
            this.store.deleteAccountingEntry(uniqueId);
        }
        const accApp = window.accountingLedgerApp || window.accountingLedger;
        if (accApp) {
            if (typeof accApp.renderStats === "function") accApp.renderStats();
            if (typeof accApp.renderHistoryTable === "function") accApp.renderHistoryTable();
        }
        this.renderPayrollSummary();
        if (window.showToast) {
            window.showToast("ยกเลิกสถานะการชำระเงินและลบออกจากสมุดบัญชีแล้ว", "info");
        } else if (window.toast && window.toast.info) {
            window.toast.info("ยกเลิกสถานะการชำระเงินแล้ว");
        }

        const googleSync = window.posGoogleSync || window.googlePOSSync;
        if (googleSync && typeof googleSync.isConfigured === "function" && googleSync.isConfigured() && typeof googleSync.deleteAccountingEntry === "function") {
            const staffCode = staff ? String(staff.id || "").replace(/^staff_/, "") : "";
            const periodLabel = period === "1-15" ? "งวด 1 (1-15)" : (period === "16-end" ? "งวด 2 (16-สิ้นเดือน)" : "ทั้งเดือน");
            const docNumber = staffCode 
                ? `PAY-${String(this.currentMonthKey || "").replace("-", "")}-${period === "1-15" ? "P1" : (period === "16-end" ? "P2" : "ALL")}-${staffCode}`
                : "";
            const title = staff ? `เงินเดือนพนักงาน: ${staff.fullName}${staff.nickname ? ` (${staff.nickname})` : ""} [${periodLabel}]` : "";
            
            googleSync.deleteAccountingEntry(uniqueId, {
                uniqueId: uniqueId,
                id: uniqueId,
                docNumber: docNumber,
                title: title,
                companyName: title,
                staffId: staffId,
                isPayroll: true
            }).catch(() => {});
        }
    }

    openUploadSlipModal(staffId, monthKey, period, netAmount) {
        const staff = this.store.getStaff(staffId);
        if (!staff) return;

        const modal = document.getElementById("modal-upload-payroll-slip");
        if (!modal) return;

        const existingPayments = this.store.getPayrollPayments(monthKey, period);
        const existing = existingPayments[staffId] || {};

        document.getElementById("upload-slip-staff-id").value = staffId;
        document.getElementById("upload-slip-month-key").value = monthKey;
        document.getElementById("upload-slip-period").value = period;
        document.getElementById("upload-slip-staff-name").textContent = `${staff.fullName} (${staff.nickname || '-'})`;
        document.getElementById("upload-slip-bank-info").textContent = `${staff.bankName || 'ไม่ระบุธนาคาร'} เลขที่: ${staff.bankAccount || '-'}`;
        document.getElementById("upload-slip-net-amount").textContent = `฿${netAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        document.getElementById("upload-slip-subtitle").textContent = `พนักงาน: ${staff.fullName} | รอบจ่าย: ${period === "1-15" ? "งวดที่ 1 (1-15)" : (period === "16-end" ? "งวดที่ 2 (16-สิ้นเดือน)" : "ทั้งเดือน")}`;

        const noteInput = document.getElementById("upload-slip-note");
        if (noteInput) noteInput.value = existing.note || "";

        const dropzone = document.getElementById("slip-dropzone");
        const fileInput = document.getElementById("input-slip-file");
        const promptEl = document.getElementById("slip-dropzone-prompt");
        const previewEl = document.getElementById("slip-dropzone-preview");
        const imgPreview = document.getElementById("img-slip-preview");

        if (existing.slipImage) {
            this.currentSlipBase64 = existing.slipImage;
            imgPreview.src = existing.slipImage;
            previewEl.classList.remove("hidden");
            promptEl.classList.add("hidden");
        } else {
            this.currentSlipBase64 = "";
            imgPreview.src = "";
            previewEl.classList.add("hidden");
            promptEl.classList.remove("hidden");
        }

        const handleFile = (file) => {
            if (!file || !file.type.startsWith("image/")) {
                alert("กรุณาเลือกไฟล์รูปภาพเท่านั้น");
                return;
            }
            const reader = new FileReader();
            reader.onload = (e) => {
                const img = new Image();
                img.onload = () => {
                    const maxDim = 1400;
                    let width = img.width;
                    let height = img.height;
                    if (width > maxDim || height > maxDim) {
                        if (width > height) {
                            height = Math.round((height * maxDim) / width);
                            width = maxDim;
                        } else {
                            width = Math.round((width * maxDim) / height);
                            height = maxDim;
                        }
                    }
                    const canvas = document.createElement("canvas");
                    canvas.width = width;
                    canvas.height = height;
                    const ctx = canvas.getContext("2d");
                    ctx.drawImage(img, 0, 0, width, height);
                    this.currentSlipBase64 = canvas.toDataURL("image/jpeg", 0.86);
                    imgPreview.src = this.currentSlipBase64;
                    previewEl.classList.remove("hidden");
                    promptEl.classList.add("hidden");
                };
                img.src = e.target.result;
            };
            reader.readAsDataURL(file);
        };

        // Support Ctrl+V paste from clipboard directly
        const handlePaste = (e) => {
            if (modal.classList.contains("hidden")) return;
            const items = (e.clipboardData || e.originalEvent?.clipboardData)?.items;
            if (items) {
                for (let i = 0; i < items.length; i++) {
                    if (items[i].type.indexOf("image") !== -1) {
                        const file = items[i].getAsFile();
                        if (file) {
                            handleFile(file);
                            e.preventDefault();
                            break;
                        }
                    }
                }
            }
        };
        if (this._slipPasteHandler) window.removeEventListener("paste", this._slipPasteHandler);
        this._slipPasteHandler = handlePaste;
        window.addEventListener("paste", handlePaste);

        if (dropzone) {
            dropzone.onclick = (e) => {
                if (e.target.id === "btn-remove-slip-preview" || e.target.closest("#btn-remove-slip-preview")) return;
                fileInput.click();
            };

            dropzone.ondragover = (e) => {
                e.preventDefault();
                dropzone.style.borderColor = "var(--primary)";
            };

            dropzone.ondragleave = () => {
                dropzone.style.borderColor = "var(--border-color)";
            };

            dropzone.ondrop = (e) => {
                e.preventDefault();
                dropzone.style.borderColor = "var(--border-color)";
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                    handleFile(e.dataTransfer.files[0]);
                }
            };
        }

        if (fileInput) {
            fileInput.onchange = (e) => {
                if (e.target.files && e.target.files.length > 0) {
                    handleFile(e.target.files[0]);
                }
            };
        }

        const btnRemove = document.getElementById("btn-remove-slip-preview");
        if (btnRemove) {
            btnRemove.onclick = (e) => {
                e.stopPropagation();
                this.currentSlipBase64 = "";
                imgPreview.src = "";
                previewEl.classList.add("hidden");
                promptEl.classList.remove("hidden");
                fileInput.value = "";
            };
        }

        const form = document.getElementById("form-upload-payroll-slip");
        if (form) {
            form.onsubmit = async (e) => {
                e.preventDefault();
                if (!this.currentSlipBase64) {
                    alert("กรุณาเลือกหรือแนบรูปภาพสลิปโอนเงินก่อนบันทึก");
                    return;
                }

                const btnSubmit = document.getElementById("btn-submit-upload-slip");
                const originalBtnHtml = btnSubmit ? btnSubmit.innerHTML : '';
                if (btnSubmit) {
                    btnSubmit.disabled = true;
                    btnSubmit.innerHTML = '<span style="display:inline-block;width:14px;height:14px;border:2px solid #fff;border-top-color:transparent;border-radius:50%;animation:spin 0.6s linear infinite;margin-right:6px;vertical-align:-2px;"></span> กำลังบันทึกและส่ง Drive...';
                }

                const paymentData = {
                    paid: true,
                    paidAt: new Date().toISOString(),
                    netAmount: netAmount,
                    slipImage: this.currentSlipBase64,
                    note: noteInput.value.trim(),
                    driveSynced: false
                };

                // Save to local store & sync to Accounting Ledger immediately
                this.store.savePayrollPayment(monthKey, period, staffId, paymentData);
                const accEntry = this.syncPayrollToAccountingLedger(staff, monthKey, period, netAmount, {
                    note: noteInput.value.trim(),
                    slipImage: this.currentSlipBase64
                });

                // Upload to Google Drive & Accounting Sheet in a single request if configured
                const googleSync = window.posGoogleSync || window.googlePOSSync || (typeof GooglePOSSync !== "undefined" ? new GooglePOSSync() : null);
                if (googleSync && typeof googleSync.isConfigured === "function" && googleSync.isConfigured()) {
                    try {
                        const uploadPayload = {
                            monthKey: monthKey,
                            period: period,
                            staffId: staffId,
                            staffName: staff.fullName,
                            netAmount: netAmount,
                            slipBase64: this.currentSlipBase64,
                            note: noteInput.value.trim(),
                            accountingEntry: accEntry ? {
                                ...accEntry,
                                imageData: "" // Avoid sending duplicate base64 inside accountingEntry
                            } : null
                        };
                        const res = await googleSync.sendToGoogle("UPLOAD_PAYROLL_SLIP", uploadPayload);
                        if (res && res.status === "success") {
                            paymentData.driveSynced = true;
                            paymentData.driveUrl = res.fileUrl || "";
                            this.store.savePayrollPayment(monthKey, period, staffId, paymentData);
                            if (accEntry) {
                                accEntry.googleSynced = true;
                                if (res.fileUrl) accEntry.imageFileUrl = res.fileUrl;
                                this.store.saveAccountingEntry(accEntry);
                            }
                        }
                    } catch (syncErr) {
                        console.warn("Google Drive Slip Sync Notice:", syncErr);
                    }
                }

                if (btnSubmit) {
                    btnSubmit.disabled = false;
                    btnSubmit.innerHTML = originalBtnHtml;
                }
                this.closeModal("modal-upload-payroll-slip");
                this.render();
                if (window.showToast) {
                    window.showToast(`📤 บันทึกสลิปเงินเดือนของ ${staff.fullName} ลง Drive และสมุดบัญชีเรียบร้อยแล้ว`, "success");
                }
            };
        }

        modal.classList.remove("hidden");
        if (window.lucide) window.lucide.createIcons();
    }

    openPreviewSlipModal(staffId, monthKey, period) {
        const staff = this.store.getStaff(staffId);
        if (!staff) return;

        const modal = document.getElementById("modal-preview-payroll-slip");
        if (!modal) return;

        const payments = this.store.getPayrollPayments(monthKey, period);
        const payment = payments[staffId];
        if (!payment || !payment.slipImage) {
            alert("ไม่พบข้อมูลรูปภาพสลิปของพนักงานคนนี้");
            return;
        }

        document.getElementById("preview-slip-staff-name").textContent = `${staff.fullName} (${staff.nickname || '-'})`;
        document.getElementById("preview-slip-subtitle").textContent = `พนักงาน: ${staff.fullName} | รอบ: ${period === "1-15" ? "งวดที่ 1 (1-15)" : (period === "16-end" ? "งวดที่ 2 (16-สิ้นเดือน)" : "ทั้งเดือน")}`;
        document.getElementById("preview-slip-date").textContent = payment.paidAt ? new Date(payment.paidAt).toLocaleString("th-TH") : "-";
        document.getElementById("preview-slip-note").textContent = payment.note || "-";
        document.getElementById("img-full-slip-preview").src = payment.slipImage;

        const statusBadge = document.getElementById("preview-slip-status-badge");
        if (statusBadge) {
            statusBadge.textContent = payment.driveSynced ? "ชำระแล้ว (Drive ✓)" : "ชำระแล้ว";
        }

        const btnDelete = document.getElementById("btn-delete-payroll-slip");
        if (btnDelete) {
            btnDelete.onclick = () => {
                if (confirm(`ต้องการลบหลักฐานสลิปโอนเงินของ ${staff.fullName} หรือไม่?`)) {
                    this.store.deletePayrollPayment(monthKey, period, staffId);
                    this.closeModal("modal-preview-payroll-slip");
                    this.render();
                    if (window.showToast) {
                        window.showToast("ลบสลิปโอนเงินเรียบร้อยแล้ว", "info");
                    }
                }
            };
        }

        modal.classList.remove("hidden");
        if (window.lucide) window.lucide.createIcons();
    }

    // ----------------------------------------------------------------------
    // SYMBOL & SHIFT SETTINGS MODAL HANDLERS
    // ----------------------------------------------------------------------
    openSymbolSettingsModal() {
        const symbols = this.store.getRosterSymbols();
        this.renderSymbolSettingsRows(symbols);
        const modal = document.getElementById("modal-roster-symbol-settings");
        if (modal) {
            modal.classList.remove("hidden");
            if (window.lucide && typeof window.lucide.createIcons === 'function') {
                window.lucide.createIcons();
            }
        }
    }

    renderSymbolSettingsRows(symbols) {
        const tbody = document.getElementById("roster-symbol-settings-tbody");
        if (!tbody) return;

        const entries = Object.entries(symbols);
        tbody.innerHTML = entries.map(([key, sym]) => {
            const code = sym.code || key;
            const name = sym.name || sym.label || "";
            const type = sym.type || "work";
            const timeRange = sym.timeRange || (sym.hrs ? `${sym.hrs} ชม.` : "-");
            const hrs = sym.hrs !== undefined ? sym.hrs : (type === "work" ? 10 : 0);
            const payMode = sym.payMode || ((sym.amount > 0 && !sym.multiplier) ? "fixed" : "rate");
            const multiplier = sym.multiplier !== undefined ? sym.multiplier : (type === "ot" ? 1.2 : (type === "unpaid" ? 0 : 1.0));
            const amount = sym.amount !== undefined ? sym.amount : (payMode === "fixed" ? 300 : 0);
            const bg = sym.bg || "#f1f5f9";
            const color = sym.color || "#1e293b";

            return `
                <tr data-symbol-key="${key}" class="symbol-setting-row" style="border-bottom: 1px solid var(--border-color); vertical-align: middle;">
                    <td style="padding: 5px; text-align: center;">
                        <input type="text" class="form-control sym-code-input" value="${code}" style="font-weight: 800; text-align: center; text-transform: uppercase; padding: 3px;" maxlength="5" required>
                    </td>
                    <td style="padding: 5px;">
                        <input type="text" class="form-control sym-name-input" value="${name}" style="font-size: 0.82rem; padding: 3px 5px;" required>
                    </td>
                    <td style="padding: 5px;">
                        <select class="form-control sym-type-select" style="font-size: 0.8rem; padding: 3px 4px;">
                            <option value="work" ${type === 'work' ? 'selected' : ''}>💼 work (เข้างานปกติ)</option>
                            <option value="ot" ${type === 'ot' ? 'selected' : ''}>⚡ ot (ล่วงเวลา)</option>
                            <option value="fixed_pay" ${type === 'fixed_pay' ? 'selected' : ''}>💵 fixed_pay (เงินเหมาจ่าย)</option>
                            <option value="off" ${type === 'off' ? 'selected' : ''}>🔴 off (วันหยุดประจำสัปดาห์)</option>
                            <option value="leave" ${type === 'leave' ? 'selected' : ''}>🏖️ leave (วันลาได้ค่าจ้าง)</option>
                            <option value="unpaid" ${type === 'unpaid' ? 'selected' : ''}>⛔ unpaid (ลาไม่รับเงิน/หักเงิน)</option>
                        </select>
                    </td>
                    <td style="padding: 5px;">
                        <input type="text" class="form-control sym-timerange-input" value="${timeRange}" style="font-size: 0.8rem; padding: 3px 5px;">
                    </td>
                    <td style="padding: 5px; text-align: center;">
                        <input type="number" class="form-control sym-hrs-input" min="0" max="24" step="0.5" value="${hrs}" style="font-size: 0.82rem; text-align: center; padding: 3px;">
                    </td>
                    <td style="padding: 5px; text-align: center;">
                        <div style="display: flex; gap: 3px; align-items: center; justify-content: center;">
                            <select class="form-control sym-paymode-select" style="width: 68px; font-size: 0.76rem; padding: 2px 3px;">
                                <option value="rate" ${payMode === 'rate' ? 'selected' : ''}>⚡ คูณ</option>
                                <option value="fixed" ${payMode === 'fixed' ? 'selected' : ''}>💵 ฿ยอด</option>
                            </select>
                            <input type="number" class="form-control sym-payval-input" min="0" max="${payMode === 'fixed' ? '50000' : '10'}" step="${payMode === 'fixed' ? '10' : '0.05'}" value="${payMode === 'fixed' ? amount : multiplier}" style="width: 68px; font-size: 0.82rem; text-align: center; padding: 3px 4px;">
                        </div>
                    </td>
                    <td style="padding: 5px; text-align: center;">
                        <div style="display: flex; gap: 4px; justify-content: center; align-items: center;">
                            <input type="color" class="sym-bg-picker" value="${bg}" title="สีพื้นหลัง" style="width: 26px; height: 24px; padding: 0; border: 1px solid var(--border-color); border-radius: 4px; cursor: pointer;">
                            <input type="color" class="sym-color-picker" value="${color}" title="สีตัวอักษร" style="width: 26px; height: 24px; padding: 0; border: 1px solid var(--border-color); border-radius: 4px; cursor: pointer;">
                        </div>
                    </td>
                    <td style="padding: 5px; text-align: center;">
                        <span class="sym-preview-badge" style="display: inline-block; min-width: 28px; padding: 2px 6px; border-radius: 4px; font-weight: 800; font-size: 0.85rem; background-color: ${bg}; color: ${color}; border: 1px solid rgba(0,0,0,0.15);">
                            ${code}
                        </span>
                    </td>
                    <td style="padding: 5px; text-align: center;">
                        <button type="button" class="btn btn-outline-danger btn-xs btn-delete-symbol-row" style="padding: 3px 8px; font-size: 0.78rem; font-weight: 700; border-radius: 4px; display: inline-flex; align-items: center; justify-content: center; gap: 3px; white-space: nowrap;" title="ลบสัญลักษณ์นี้">
                            🗑️ ลบ
                        </button>
                    </td>
                </tr>
            `;
        }).join('');

        this.bindSymbolRowEvents(tbody);
    }

    bindSymbolRowEvents(tbody) {
        tbody.querySelectorAll(".symbol-setting-row").forEach(row => {
            this.bindSingleSymbolRowEvents(row, tbody);
        });
    }

    bindSingleSymbolRowEvents(row, tbody) {
        if (!row || row.dataset.eventsBound === "true") return;
        row.dataset.eventsBound = "true";

        const codeInput = row.querySelector(".sym-code-input");
        const bgPicker = row.querySelector(".sym-bg-picker");
        const colorPicker = row.querySelector(".sym-color-picker");
        const typeSelect = row.querySelector(".sym-type-select");
        const hrsInput = row.querySelector(".sym-hrs-input");
        const payModeSelect = row.querySelector(".sym-paymode-select");
        const payValInput = row.querySelector(".sym-payval-input");
        const previewBadge = row.querySelector(".sym-preview-badge");
        const btnDelete = row.querySelector(".btn-delete-symbol-row");

        const updatePreview = () => {
            if (previewBadge && codeInput && bgPicker && colorPicker) {
                previewBadge.textContent = codeInput.value.trim().toUpperCase() || "?";
                previewBadge.style.backgroundColor = bgPicker.value;
                previewBadge.style.color = colorPicker.value;
            }
        };

        if (codeInput) codeInput.addEventListener("input", updatePreview);
        if (bgPicker) bgPicker.addEventListener("input", updatePreview);
        if (colorPicker) colorPicker.addEventListener("input", updatePreview);

        if (payModeSelect && payValInput) {
            payModeSelect.addEventListener("change", () => {
                const mode = payModeSelect.value;
                if (mode === "fixed") {
                    payValInput.step = "10";
                    payValInput.max = "50000";
                    payValInput.placeholder = "บาท";
                    const cur = parseFloat(payValInput.value) || 0;
                    if (cur <= 5) {
                        payValInput.value = "300";
                    }
                } else {
                    payValInput.step = "0.05";
                    payValInput.max = "10";
                    payValInput.placeholder = "ตัวคูณ";
                    const cur = parseFloat(payValInput.value) || 0;
                    if (cur > 10) {
                        payValInput.value = "1.2";
                    } else if (cur === 0) {
                        payValInput.value = "1.0";
                    }
                }
            });
        }

        if (typeSelect) {
            typeSelect.addEventListener("change", () => {
                const t = typeSelect.value;
                if (t === "work") {
                    if (hrsInput.value === "0" || !hrsInput.value) hrsInput.value = "10";
                } else if (t === "ot") {
                    if (hrsInput.value === "0" || !hrsInput.value) hrsInput.value = "2";
                    if (payModeSelect && payModeSelect.value === "rate" && (!payValInput.value || payValInput.value === "1")) {
                        payValInput.value = "1.2";
                    }
                } else if (t === "fixed_pay") {
                    if (payModeSelect) {
                        payModeSelect.value = "fixed";
                        payModeSelect.dispatchEvent(new Event("change"));
                    }
                } else if (t === "unpaid") {
                    hrsInput.value = "0";
                    if (payModeSelect && payModeSelect.value === "rate") payValInput.value = "0";
                } else if (t === "off" || t === "leave") {
                    hrsInput.value = "0";
                }
            });
        }

        if (btnDelete) {
            btnDelete.onclick = (e) => {
                e.stopPropagation();
                const parentTbody = tbody || row.closest("tbody");
                if (parentTbody && parentTbody.querySelectorAll(".symbol-setting-row").length <= 1) {
                    alert("ต้องมีสัญลักษณ์อย่างน้อย 1 รายการ ไม่สามารถลบทั้งหมดได้");
                    return;
                }
                const code = row.querySelector(".sym-code-input")?.value.trim() || "";
                row.remove();
                if (window.showToast) {
                    window.showToast(`ลบสัญลักษณ์ "${code}" ออกจากตารางแล้ว`, "info");
                }
            };
        }
    }

    addNewSymbolRowToModal() {
        const tbody = document.getElementById("roster-symbol-settings-tbody");
        if (!tbody) return;

        // Find a unique default code
        const existingCodes = new Set();
        tbody.querySelectorAll(".sym-code-input").forEach(input => {
            existingCodes.add(input.value.trim().toUpperCase());
        });

        const candidateCodes = ["OT1", "OT2", "N", "D", "M3", "M4", "E", "S1", "C1", "TR"];
        let nextCode = "OT1";
        for (let cand of candidateCodes) {
            if (!existingCodes.has(cand)) {
                nextCode = cand;
                break;
            }
        }
        if (existingCodes.has(nextCode)) {
            nextCode = `S${tbody.querySelectorAll(".symbol-setting-row").length + 1}`;
        }

        const isOTCandidate = nextCode.startsWith("OT");
        const defaultType = isOTCandidate ? "ot" : "work";
        const defaultHrs = isOTCandidate ? 2 : 8;

        const template = document.createElement("template");
        const newRowHtml = `
            <tr data-symbol-key="CUSTOM_${Date.now()}" class="symbol-setting-row" style="border-bottom: 1px solid var(--border-color); vertical-align: middle; background-color: rgba(34, 197, 94, 0.08); transition: background-color 1s ease;">
                <td style="padding: 5px; text-align: center;">
                    <input type="text" class="form-control sym-code-input" value="${nextCode}" style="font-weight: 800; text-align: center; text-transform: uppercase; padding: 3px;" maxlength="5" required>
                </td>
                <td style="padding: 5px;">
                    <input type="text" class="form-control sym-name-input" value="กะใหม่ (${nextCode})" style="font-size: 0.82rem; padding: 3px 5px;" required>
                </td>
                <td style="padding: 5px;">
                    <select class="form-control sym-type-select" style="font-size: 0.8rem; padding: 3px 4px;">
                        <option value="work" ${defaultType === 'work' ? 'selected' : ''}>💼 work (เข้างานปกติ)</option>
                        <option value="ot" ${defaultType === 'ot' ? 'selected' : ''}>⚡ ot (ล่วงเวลา)</option>
                        <option value="fixed_pay">💵 fixed_pay (เงินเหมาจ่าย)</option>
                        <option value="off">🔴 off (วันหยุดประจำสัปดาห์)</option>
                        <option value="leave">🏖️ leave (วันลาได้ค่าจ้าง)</option>
                        <option value="unpaid">⛔ unpaid (ลาไม่รับเงิน/หักเงิน)</option>
                    </select>
                </td>
                <td style="padding: 5px;">
                    <input type="text" class="form-control sym-timerange-input" value="${isOTCandidate ? 'ล่วงเวลา' : '08:00 - 17:00 น.'}" style="font-size: 0.8rem; padding: 3px 5px;">
                </td>
                <td style="padding: 5px; text-align: center;">
                    <input type="number" class="form-control sym-hrs-input" min="0" max="24" step="0.5" value="${defaultHrs}" style="font-size: 0.82rem; text-align: center; padding: 3px;">
                </td>
                <td style="padding: 5px; text-align: center;">
                    <div style="display: flex; gap: 3px; align-items: center; justify-content: center;">
                        <select class="form-control sym-paymode-select" style="width: 68px; font-size: 0.76rem; padding: 2px 3px;">
                            <option value="rate" selected>⚡ คูณ</option>
                            <option value="fixed">💵 ฿ยอด</option>
                        </select>
                        <input type="number" class="form-control sym-payval-input" min="0" max="10" step="0.05" value="${isOTCandidate ? '1.2' : '1.0'}" style="width: 68px; font-size: 0.82rem; text-align: center; padding: 3px 4px;">
                    </div>
                </td>
                <td style="padding: 5px; text-align: center;">
                    <div style="display: flex; gap: 4px; justify-content: center; align-items: center;">
                        <input type="color" class="sym-bg-picker" value="${isOTCandidate ? '#fbcfe8' : '#e0e7ff'}" title="สีพื้นหลัง" style="width: 26px; height: 24px; padding: 0; border: 1px solid var(--border-color); border-radius: 4px; cursor: pointer;">
                        <input type="color" class="sym-color-picker" value="${isOTCandidate ? '#9d174d' : '#3730a3'}" title="สีตัวอักษร" style="width: 26px; height: 24px; padding: 0; border: 1px solid var(--border-color); border-radius: 4px; cursor: pointer;">
                    </div>
                </td>
                <td style="padding: 5px; text-align: center;">
                    <span class="sym-preview-badge" style="display: inline-block; min-width: 28px; padding: 2px 6px; border-radius: 4px; font-weight: 800; font-size: 0.85rem; background-color: ${isOTCandidate ? '#fbcfe8' : '#e0e7ff'}; color: ${isOTCandidate ? '#9d174d' : '#3730a3'}; border: 1px solid rgba(0,0,0,0.15);">
                        ${nextCode}
                    </span>
                </td>
                <td style="padding: 5px; text-align: center;">
                    <button type="button" class="btn btn-outline-danger btn-xs btn-delete-symbol-row" style="padding: 3px 8px; font-size: 0.78rem; font-weight: 700; border-radius: 4px; display: inline-flex; align-items: center; justify-content: center; gap: 3px; white-space: nowrap;" title="ลบสัญลักษณ์นี้">
                        🗑️ ลบ
                    </button>
                </td>
            </tr>
        `.trim();
        
        template.innerHTML = newRowHtml;
        const newRow = template.content.firstElementChild;
        tbody.appendChild(newRow);
        this.bindSingleSymbolRowEvents(newRow, tbody);

        // Fade highlight background back after 1.5s
        setTimeout(() => {
            if (newRow) newRow.style.backgroundColor = "";
        }, 1500);

        // Auto-scroll modal table to bottom so user sees newly added row immediately
        const scrollContainer = tbody.closest(".table-responsive") || tbody.closest(".modal-body");
        if (scrollContainer) {
            scrollContainer.scrollTop = scrollContainer.scrollHeight;
        }
        newRow.scrollIntoView({ behavior: "smooth", block: "nearest" });

        const codeInput = newRow.querySelector(".sym-code-input");
        if (codeInput) {
            codeInput.focus();
            codeInput.select();
        }

        if (window.showToast) {
            window.showToast(`เพิ่มแถวสัญลักษณ์ "${nextCode}" แล้ว (1 แถว)`, "success");
        }
    }

    loadPresetIntoModal(presetId) {
        const presets = this.store.getRosterSymbolPresets();
        if (presets[presetId]) {
            this.renderSymbolSettingsRows(presets[presetId].symbols);
            if (window.showToast) {
                window.showToast(`โหลด Preset "${presets[presetId].name}" เข้าสู่แบบฟอร์มแล้ว (กดบันทึกเพื่อยืนยัน)`, "info");
            }
        }
    }

    resetSymbolsToDefaultInModal() {
        if (confirm("ต้องการคืนค่าสัญลักษณ์และกะทำงานเป็นค่าเริ่มต้นใช่หรือไม่?")) {
            const def = this.store.getDefaultRosterSymbols();
            this.renderSymbolSettingsRows(def);
            if (window.showToast) {
                window.showToast("คืนค่าสัญลักษณ์เริ่มต้นแล้ว (กดบันทึกเพื่อยืนยัน)", "info");
            }
        }
    }

    saveSymbolSettingsFromModal() {
        const tbody = document.getElementById("roster-symbol-settings-tbody");
        if (!tbody) return;

        const rows = tbody.querySelectorAll(".symbol-setting-row");
        const newSymbols = {};
        const seenCodes = new Set();

        for (let row of rows) {
            const codeInput = row.querySelector(".sym-code-input");
            const nameInput = row.querySelector(".sym-name-input");
            const typeSelect = row.querySelector(".sym-type-select");
            const timeRangeInput = row.querySelector(".sym-timerange-input");
            const hrsInput = row.querySelector(".sym-hrs-input");
            const payModeSelect = row.querySelector(".sym-paymode-select");
            const payValInput = row.querySelector(".sym-payval-input");
            const bgPicker = row.querySelector(".sym-bg-picker");
            const colorPicker = row.querySelector(".sym-color-picker");

            const code = (codeInput?.value || "").trim().toUpperCase();
            if (!code) {
                alert("กรุณากรอกรหัสสัญลักษณ์ให้ครบทุกแถว");
                codeInput?.focus();
                return;
            }

            if (seenCodes.has(code)) {
                alert(`รหัสสัญลักษณ์ "${code}" ซ้ำกัน กรุณาเปลี่ยนให้ไม่ซ้ำ`);
                codeInput?.focus();
                return;
            }
            seenCodes.add(code);

            const name = (nameInput?.value || "").trim() || code;
            const type = typeSelect?.value || "work";
            const timeRange = (timeRangeInput?.value || "").trim() || "-";
            const hrs = parseFloat(hrsInput?.value) || 0;
            const payMode = payModeSelect?.value || "rate";
            const payVal = parseFloat(payValInput?.value) || 0;
            const multiplier = payMode === "rate" ? (payVal || 1.0) : 1.0;
            const amount = payMode === "fixed" ? payVal : 0;
            const bg = bgPicker?.value || "#f1f5f9";
            const color = colorPicker?.value || "#1e293b";

            let label = name;
            if (payMode === "fixed" && amount > 0) {
                label = `${name} (฿${amount}${hrs > 0 ? ` ${hrs} ชม.` : ''})`.trim();
            } else if (timeRange && timeRange !== "-" && !name.includes(timeRange)) {
                label = `${name} (${timeRange}${hrs > 0 ? ` ${hrs} ชม.` : ''})`.trim();
            }

            newSymbols[code] = {
                code: code,
                name: name,
                label: label,
                type: type,
                timeRange: timeRange,
                hrs: hrs,
                payMode: payMode,
                multiplier: multiplier,
                amount: amount,
                bg: bg,
                color: color
            };
        }

        this.store.saveRosterSymbols(newSymbols);

        const modal = document.getElementById("modal-roster-symbol-settings");
        if (modal) modal.classList.add("hidden");

        this.render();
        this.renderBrushPalette();
        this.renderLegend();
        this.renderPayrollSummary();

        if (window.showToast) {
            window.showToast("บันทึกการตั้งค่าสัญลักษณ์ & กะงานเรียบร้อยแล้ว", "success");
        }
    }

    printPayrollSummary(monthKey, period) {
        const monthInfo = this.getMonthInfo(monthKey);
        const staffList = this.store.getStaffList();
        const activeRoster = this.store.getRoster(monthKey);
        const payments = this.store.getPayrollPayments(monthKey, period);

        const periodLabel = period === "1-15" ? `งวดที่ 1 (วันที่ 1 - 15 ${monthInfo.thaiMonthName})` :
                           (period === "16-end" ? `งวดที่ 2 (วันที่ 16 - ${monthInfo.daysInMonth} ${monthInfo.thaiMonthName})` :
                           `ทั้งเดือน (${monthInfo.thaiMonthName} ${monthInfo.year + 543})`);

        let totalBase = 0;
        let totalOT = 0;
        let totalAllow = 0;
        let totalDeduct = 0;
        let grandTotal = 0;

        const rows = staffList.map(staff => {
            const sum = this.calculateStaffSummaryForPeriod(staff, activeRoster, monthInfo, period);
            const p = payments[staff.id];
            const isPaid = !!(p && p.paid);

            totalBase += sum.basePay;
            totalOT += sum.otPay;
            totalAllow += sum.totalAllowances;
            totalDeduct += sum.woDeduction;
            grandTotal += sum.netPay;

            return `
                <tr>
                    <td style="text-align: left; padding: 6px 8px;">
                        <strong>${staff.fullName}</strong> (${staff.nickname || '-'})
                        <div style="font-size: 9px; color: #475569;">${staff.position} | ${staff.bankName || ''} (${staff.bankAccount || '-'})</div>
                    </td>
                    <td>${sum.workDays} วัน (${sum.workHours} ชม.)</td>
                    <td>${sum.offDays} วัน</td>
                    <td>V:${sum.vDays} | CO:${sum.coDays} | S:${sum.sDays} | PH:${sum.phDays}</td>
                    <td>${sum.woDays > 0 ? `${sum.woDays} วัน` : '-'}</td>
                    <td>${sum.otHours > 0 ? `${sum.otHours} ชม. (฿${sum.otPay.toLocaleString()})` : '-'}</td>
                    <td style="text-align: right; padding-right: 6px;">฿${sum.basePay.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                    <td style="text-align: right; padding-right: 6px;">${sum.totalAllowances > 0 ? `฿${sum.totalAllowances.toLocaleString()}` : '-'}</td>
                    <td style="text-align: right; padding-right: 6px;">${sum.woDeduction > 0 ? `฿${sum.woDeduction.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '-'}</td>
                    <td style="text-align: right; padding-right: 6px; font-weight: bold; color: #16a34a;">฿${sum.netPay.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                    <td style="font-weight: 600; color: ${isPaid ? '#15803d' : '#64748b'};">${isPaid ? '✓ โอนแล้ว' : 'รอชำระ'}</td>
                </tr>
            `;
        }).join('');

        const printWindow = window.open("", "_blank", "width=1200,height=800");
        if (!printWindow) {
            alert("กรุณาอนุญาต Pop-up เพื่อเปิดหน้าพิมพ์สรุปเงินเดือน");
            return;
        }

        const html = `
            <!DOCTYPE html>
            <html lang="th">
            <head>
                <meta charset="UTF-8">
                <title>ใบสรุปการจ่ายค่าจ้างพนักงาน - ${periodLabel}</title>
                <style>
                    * {
                        box-sizing: border-box;
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                        color-adjust: exact !important;
                    }
                    @page { size: A4 landscape; margin: 8mm; }
                    html, body {
                        height: 100%;
                        min-height: 100%;
                        margin: 0;
                        padding: 0;
                        background: #fff;
                    }
                    body {
                        font-family: 'Prompt', 'Segoe UI', Tahoma, sans-serif;
                        color: #000;
                        font-size: 11px;
                        display: flex;
                        flex-direction: column;
                        justify-content: center;
                        align-items: center;
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                    }
                    .print-page-wrapper {
                        width: 100%;
                        max-width: 100%;
                        margin: auto 0;
                        display: flex;
                        flex-direction: column;
                        padding: 10px;
                    }
                    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #1e293b; padding-bottom: 8px; margin-bottom: 12px; }
                    .brand { font-size: 20px; font-weight: 800; color: #1e293b; }
                    .title { font-size: 14px; font-weight: 700; color: #334155; }
                    table { width: 100%; border-collapse: collapse; text-align: center; font-size: 10px; }
                    th, td { border: 1px solid #cbd5e1; padding: 5px 3px; }
                    th { background-color: #f1f5f9 !important; font-weight: 700; color: #1e293b !important; }
                    .total-row { background-color: #f8fafc !important; font-weight: bold; font-size: 11px; }
                    .sign-section { display: flex; justify-content: space-between; margin-top: 30px; text-align: center; }
                    .sign-box { width: 200px; border-top: 1px dashed #334155; padding-top: 6px; font-size: 11px; }
                </style>
            </head>
            <body>
                <div class="print-page-wrapper">
                    <div class="header">
                        <div>
                            <div class="brand">NIMBUS COFFEE AND CHILL</div>
                            <div class="title">ใบสรุปการเข้างาน วันหยุด วันลา OT และการจ่ายค่าจ้างรายบุคคล</div>
                        </div>
                        <div style="text-align: right;">
                            <div><strong>รอบการจ่าย:</strong> ${periodLabel}</div>
                            <div><strong>วันที่พิมพ์:</strong> ${new Date().toLocaleDateString('th-TH')}</div>
                        </div>
                    </div>

                    <table>
                        <thead>
                            <tr>
                                <th style="width: 170px;">ชื่อ-สกุล (ชื่อเล่น)</th>
                                <th>เข้างาน</th>
                                <th>วันหยุด</th>
                                <th>วันลา</th>
                                <th>ลาไม่รับเงิน</th>
                                <th>OT (ชม./บาท)</th>
                                <th>ฐานค่าจ้าง</th>
                                <th>เงินพิเศษ</th>
                                <th>หักเงิน</th>
                                <th>ยอดสุทธิที่จ่าย</th>
                                <th>สถานะ</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${rows}
                            <tr class="total-row">
                                <td colspan="6" style="text-align: right; padding-right: 10px;">ยอดรวมทั้งสิ้น (${staffList.length} คน) :</td>
                                <td style="text-align: right; padding-right: 6px;">฿${totalBase.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                                <td style="text-align: right; padding-right: 6px;">฿${totalAllow.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                                <td style="text-align: right; padding-right: 6px;">฿${totalDeduct.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                                <td style="text-align: right; padding-right: 6px; color: #16a34a;">฿${grandTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                                <td></td>
                            </tr>
                        </tbody>
                    </table>

                    <div class="sign-section">
                        <div>
                            <br><br>
                            <div class="sign-box">ผู้จัดทำ / ฝ่ายบุคคล</div>
                        </div>
                        <div>
                            <br><br>
                            <div class="sign-box">ผู้ตรวจสอบ</div>
                        </div>
                        <div>
                            <br><br>
                            <div class="sign-box">ผู้อนุมัติจ่าย / เจ้าของกิจการ</div>
                        </div>
                    </div>
                </div>

                <script>window.onload = function() { window.print(); };</script>
            </body>
            </html>
        `;

        printWindow.document.open();
        printWindow.document.write(html);
        printWindow.document.close();
    }
}

// Global Roster Manager Instance
window.staffRosterManager = new StaffRosterManager();
