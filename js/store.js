/* ==========================================================================
   SMART POS - STATE MANAGEMENT & LOCAL STORAGE PERSISTENCE
   ========================================================================== */

class POSStore {
    constructor() {
        this.STORAGE_KEY = "SMART_POS_APP_V1";
        
        // Active State
        this.shopInfo = {};
        this.categories = [];
        this.products = [];
        this.productOptions = [];
        this.cart = [];
        this.orders = [];
        this.heldBills = []; // Array of { id, number, name, isHeld, cart, discount, orderType, timestamp }
        this.currentPreset = "cafe";
        this.theme = "light";
        this.orderType = "dine-in"; // 'dine-in' | 'takeaway'
        
        // Cart Modifiers
        this.discount = { type: "percent", value: 0 }; // type: 'percent' | 'fixed'
        this.appliedDiscounts = []; // [{ uid, id, name, type: 'percent'|'fixed', value }] — max 1 percent, unlimited fixed!
        this.isVatEnabled = true;

        // Members & Loyalty State
        this.members = [];
        this.loyaltySettings = {
            enabled: true,
            calcMode: "amount", // 'amount' (\u0E17\u0E38\u0E01\u0E46 X \u0E1A\u0E32\u0E17 = 1 \u0E41\u0E15\u0E49\u0E21) | 'item' (\u0E17\u0E38\u0E01\u0E46 X \u0E41\u0E01\u0E49\u0E27/\u0E0A\u0E34\u0E49\u0E19 = 1 \u0E41\u0E15\u0E49\u0E21)
            amountPerPoint: 50,
            itemsPerPoint: 1,
            redeemPoints: 10,
            redeemDiscount: 70,
            earningCategories: [],
            redeemCategories: []
        };
        this.cartMember = null;
        this.isRedeemingPoints = false;
        this.redeemedCartItemId = null;
        this.redeemedCartItemId = null;
        this.customPages = [{ id: "page_1", name: "หน้าเปล่า 1", slots: Array(32).fill(null) }];
        this.discountPresets = [
            { id: "disc_1", name: "ส่วนลด 10%", type: "percent", value: 10, enabled: true },
            { id: "disc_2", name: "ส่วนลด ฿20", type: "fixed", value: 20, enabled: true },
            { id: "disc_3", name: "ส่วนลดพนักงาน 50%", type: "percent", value: 50, enabled: true }
        ];

        // Staff & Roster & Payroll State
        this.staffList = [];
        this.rosterSchedules = {}; // { 'YYYY-MM': { cells: {...}, ... } }
        this.holidays = {}; // { 'YYYY-MM-DD': '\u0E27\u0E31\u0E19\u0E2A\u0E33\u0E04\u0E31\u0E0D' }
        this.payrollPayments = {}; // { 'YYYY-MM': { '1-15': { [staffId]: { paid, slipImage, paidAt, note, driveSynced } } } }
        this.rosterSettings = {
            normalWorkHours: 10,
            otRateReason1: 1.25, // \u0E25\u0E39\u0E01\u0E08\u0E49\u0E32\u0E07\u0E23\u0E49\u0E2D\u0E07\u0E02\u0E2D\u0E17\u0E33\u0E07\u0E32\u0E19\u0E25\u0E48\u0E27\u0E07\u0E40\u0E27\u0E25\u0E32\u0E43\u0E19\u0E27\u0E31\u0E19\u0E2B\u0E22\u0E38\u0E14\u0E1B\u0E23\u0E30\u0E08\u0E33\u0E2A\u0E31\u0E1B\u0E14\u0E32\u0E2B\u0E4C
            otRateReason2: 1.2,  // \u0E19\u0E32\u0E22\u0E08\u0E49\u0E32\u0E07\u0E23\u0E49\u0E2D\u0E07\u0E02\u0E2D\u0E43\u0E2B\u0E49\u0E17\u0E33\u0E07\u0E32\u0E19\u0E25\u0E48\u0E27\u0E07\u0E40\u0E27\u0E25\u0E32\u0E43\u0E19\u0E27\u0E31\u0E19\u0E1B\u0E01\u0E15\u0E34
            otRateReason3: 1.5   // \u0E19\u0E32\u0E22\u0E08\u0E49\u0E32\u0E07\u0E23\u0E49\u0E2D\u0E07\u0E02\u0E2D\u0E43\u0E2B\u0E49\u0E17\u0E33\u0E07\u0E32\u0E19\u0E25\u0E48\u0E27\u0E07\u0E40\u0E27\u0E25\u0E32\u0E43\u0E19\u0E27\u0E31\u0E19\u0E2B\u0E22\u0E38\u0E14
        };
        this.rosterSymbols = {};
        this.staffLeaveSettings = this.getDefaultStaffLeaveSettings();

        // Invoices, Receipts & Expense Advance Slips State
        this.expenseInvoices = [];
        this.holdingInvoices = [];
        this.vendorProfiles = [];
        this.dailySettlements = [];
        
        // Shop Bank Accounts & Users / Cashier State
        this.shopBankAccounts = [];
        this.users = [];
        this.currentUser = null;
        this.accountingEntries = []; // Local cache of \u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E1A\u0E31\u0E0D\u0E0A\u0E35
        this.orderSequence = 0; // Digital order counter 000000 - 999999
        this.geminiApiKey = localStorage.getItem("SMART_POS_GEMINI_API_KEY") || "";

        // Listeners for UI reactivity
        this.listeners = [];

        // Performance: debounced localStorage persistence & IndexedDB image deduplication
        this._saveTimer = null;
        this._pendingSave = false;
        this._vaultedFingerprints = new Map();
        if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
            const flushHandler = () => {
                if (this._pendingSave) this._flushSaveNow();
            };
            window.addEventListener("beforeunload", flushHandler);
            window.addEventListener("pagehide", flushHandler);
            if (typeof document !== "undefined") {
                document.addEventListener("visibilitychange", () => {
                    if (document.visibilityState === "hidden" && this._pendingSave) {
                        this._flushSaveNow();
                    }
                });
            }
        }

        this.init();
        this.ensureNimbusRealCatalogSeeded();
    }

    /**
     * Automatically seed the 274 real Nimbus Coffee products on first load / upgrade from demo p1-p12 items
     * so every device opening the Netlify web app gets the full real menu immediately.
     */
    ensureNimbusRealCatalogSeeded() {
        try {
            if (typeof window === "undefined" || !window.NIMBUS_REAL_CATALOG) return;
            const seed = window.NIMBUS_REAL_CATALOG;
            if (!Array.isArray(seed.products) || seed.products.length === 0) return;
            const seedKey = "NIMBUS_CATALOG_SEED_VER";
            const alreadySeededVer = localStorage.getItem(seedKey);
            const curProds = Array.isArray(this.products) ? this.products : [];
            const isOnlyDemoCatalog = curProds.length === 0 || (curProds.length <= 15 && curProds.every(p => p && /^p\d+$/i.test(String(p.id || ""))));
            if (isOnlyDemoCatalog && alreadySeededVer !== seed.version) {
                this.categories = JSON.parse(JSON.stringify(seed.categories || []));
                this.products = JSON.parse(JSON.stringify(seed.products || []));
                localStorage.setItem(seedKey, seed.version);
                this.save();
            }
        } catch (e) {
            console.warn("[POSStore] ensureNimbusRealCatalogSeeded warning:", e);
        }
    }

    /**
     * Apply remote products & categories from Google Sheets (Real-Time Multi-Device Sync)
     * Preserves local images & option bindings without triggering an infinite push loop.
     */
    applyRemoteProducts(remoteProducts = []) {
        if (!Array.isArray(remoteProducts) || remoteProducts.length === 0) return { changed: false, count: 0 };
        const oldById = new Map((this.products || []).map(p => [String(p.id), p]));
        const newCats = [{ id: "cat_all", name: "ทั้งหมด", icon: "grid" }];
        const catByName = new Map();
        // Preserve existing category IDs by name
        (this.categories || []).forEach(c => {
            if (c && c.id !== "cat_all" && c.name) {
                catByName.set(c.name.trim().toLowerCase(), c);
            }
        });
        let catSeq = 1;
        const nextProducts = [];
        remoteProducts.forEach((rp, idx) => {
            if (!rp || !rp.name) return;
            const id = String(rp.id || ("p_gs_" + (idx + 1))).trim();
            const catName = String(rp.categoryName || rp.category || "ไม่ระบุหมวดหมู่").trim() || "ไม่ระบุหมวดหมู่";
            const catKey = catName.toLowerCase();
            let catObj = catByName.get(catKey);
            if (!catObj) {
                catObj = { id: catName === "ไม่ระบุหมวดหมู่" ? "cat_uncategorized" : ("cat_gs_" + (catSeq++)), name: catName };
                catByName.set(catKey, catObj);
            }
            if (!newCats.some(c => c.id === catObj.id)) newCats.push(catObj);

            const prev = oldById.get(id) || {};
            const trackStock = Boolean(rp.trackStock);
            nextProducts.push({
                ...prev,
                id: id,
                sku: String(rp.sku || prev.sku || id),
                name: String(rp.name).trim(),
                category: catObj.id,
                price: Number(rp.price) || 0,
                cost: Number(rp.cost) || 0,
                stock: Number(rp.stock) || 0,
                trackStock: trackStock,
                unlimitedStock: !trackStock,
                isActive: rp.isActive !== false,
                optionGroupIds: Array.isArray(prev.optionGroupIds) ? prev.optionGroupIds : [],
                icon: prev.icon || "📦",
                updatedAt: rp.updatedAt || prev.updatedAt || new Date().toISOString()
            });
        });

        const prevSig = JSON.stringify((this.products || []).map(p => [p.id, p.name, p.category, p.price, p.cost, p.stock, p.trackStock, p.isActive]));
        const nextSig = JSON.stringify(nextProducts.map(p => [p.id, p.name, p.category, p.price, p.cost, p.stock, p.trackStock, p.isActive]));
        if (prevSig === nextSig) {
            return { changed: false, count: nextProducts.length };
        }
        this.categories = newCats;
        this.products = nextProducts;
        this.save();
        return { changed: true, count: nextProducts.length };
    }

    createDefaultHeldSlots() {
        const slots = [];
        for (let i = 1; i <= 15; i++) {
            slots.push({
                id: "slot_" + i,
                number: i,
                name: "\u0E1A\u0E34\u0E25 " + i,
                isHeld: false,
                cart: [],
                discount: { type: "percent", value: 0 },
                orderType: "dine-in",
                timestamp: null
            });
        }
        return slots;
    }

    getDefaultMembers() {
        return [
            {
                id: "mem_1",
                name: "\u0E2A\u0E21\u0E0A\u0E32\u0E22 \u0E43\u0E08\u0E14\u0E35",
                phone: "0891234567",
                createdAt: "2026-01-15T08:30:00.000Z",
                lastVisit: "2026-08-25T14:20:00.000Z",
                visitCount: 12,
                points: 15
            },
            {
                id: "mem_2",
                name: "\u0E27\u0E31\u0E19\u0E20\u0E32\u0E27\u0E35 \u0E23\u0E31\u0E01\u0E14\u0E35",
                phone: "0812345678",
                createdAt: "2026-02-10T10:15:00.000Z",
                lastVisit: "2026-08-22T11:20:00.000Z",
                visitCount: 8,
                points: 22
            }
        ];
    }

    getDefaultShopBankAccounts() {
        return [
            {
                id: "bank_1",
                bankName: "\u0E01\u0E2A\u0E34\u0E01\u0E23\u0E44\u0E17\u0E22 (KBANK)",
                accountName: "Nimbus Kbank",
                accountNumber: "186-1-35369-5",
                isDefaultIncome: true,
                isDefaultDestination: false,
                color: "#10b981",
                notes: "\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E23\u0E31\u0E1A\u0E40\u0E07\u0E34\u0E19\u0E2B\u0E19\u0E49\u0E32\u0E23\u0E49\u0E32\u0E19 / PromptPay"
            },
            {
                id: "bank_2",
                bankName: "\u0E01\u0E2A\u0E34\u0E01\u0E23\u0E44\u0E17\u0E22 (MAKE by KBANK)",
                accountName: "MAKE by Kbank",
                accountNumber: "186-1-35369-5",
                isDefaultIncome: false,
                isDefaultDestination: true,
                color: "#06b6d4",
                notes: "\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E1E\u0E31\u0E01\u0E40\u0E07\u0E34\u0E19 / \u0E40\u0E07\u0E34\u0E19\u0E42\u0E2D\u0E19\u0E1B\u0E25\u0E32\u0E22\u0E17\u0E32\u0E07 / \u0E08\u0E31\u0E14\u0E01\u0E32\u0E23\u0E04\u0E48\u0E32\u0E43\u0E0A\u0E49\u0E08\u0E48\u0E32\u0E22"
            }
        ];
    }

    getDefaultUsers() {
        return [
            {
                id: "user_owner",
                username: "\u0E40\u0E08\u0E49\u0E32\u0E02\u0E2D\u0E07\u0E23\u0E49\u0E32\u0E19 (Owner)",
                email: "owner@nimbuscoffee.com",
                role: "owner",
                userCode: "AA",
                pin: "0605",
                avatar: "crown",
                isCurrent: false
            },
            {
                id: "user_cashier",
                username: "User 1 (\u0E1E\u0E19\u0E31\u0E01\u0E07\u0E32\u0E19\u0E2B\u0E19\u0E49\u0E32\u0E1A\u0E49\u0E32\u0E19)",
                email: "cashier@nimbuscoffee.com",
                role: "cashier",
                userCode: "BA",
                pin: "",
                avatar: "user",
                isCurrent: true
            }
        ];
    }

    ensureDefaultPinsMigrated() {
        if (!Array.isArray(this.users) || this.users.length === 0) {
            this.users = this.getDefaultUsers();
        }
        const owner = this.users.find(u => u && (u.id === "user_owner" || u.role === "owner"));
        if (owner && (!owner.pin || owner.pin === "1234")) {
            owner.pin = "0605";
        }
        const cashier = this.users.find(u => u && (u.id === "user_cashier" || u.role === "cashier"));
        if (cashier && (cashier.pin === "0000" || cashier.pin === "1111")) {
            cashier.pin = "";
        }
    }

    verifyUserPin(pinInput) {
        const clean = String(pinInput || "").trim();
        if (!/^\d{4}$/.test(clean)) return null;
        this.ensureDefaultPinsMigrated();
        return this.users.find(u => u && (u.role === "owner" || u.role === "admin") && String(u.pin || "").trim() === clean) || null;
    }

    logPinAuditEvent(action, userObj = null, detail = "") {
        if (!Array.isArray(this.pinAuditLogs)) this.pinAuditLogs = [];
        this.pinAuditLogs.unshift({
            timestamp: new Date().toISOString(),
            action: String(action || ""),
            userId: userObj ? userObj.id : "",
            username: userObj ? userObj.username : "",
            role: userObj ? userObj.role : "",
            detail: String(detail || "")
        });
        if (this.pinAuditLogs.length > 200) {
            this.pinAuditLogs = this.pinAuditLogs.slice(0, 200);
        }
        this.save();
    }

    getDefaultStaff() {
        return [
            {
                id: "staff_1",
                nickname: "\u0E21\u0E34\u0E01\u0E01\u0E35\u0E49",
                fullName: "\u0E21\u0E34\u0E01\u0E01\u0E35\u0E49 \u0E17\u0E14\u0E2A\u0E2D\u0E1A",
                position: "Full-Time",
                type: "monthly",
                salary: 15000,
                dailyWage: 500,
                hourlyWage: 50,
                status: "active",
                joinDate: "2026-01-01",
                resignationDate: null,
                phone: "089-111-2222",
                leaves: { PH: 13, V: 6, CO: 6, S: 30 }
            },
            {
                id: "staff_2",
                nickname: "\u0E15\u0E31\u0E4A\u0E01",
                fullName: "\u0E15\u0E31\u0E4A\u0E01 \u0E17\u0E14\u0E2A\u0E2D\u0E1A",
                position: "Part-Time",
                type: "shift",
                salary: 0,
                dailyWage: 350,
                hourlyWage: 43.75,
                status: "active",
                joinDate: "2026-02-01",
                resignationDate: null,
                phone: "089-333-4444",
                leaves: { PH: 13, V: 6, CO: 6, S: 30 }
            }
        ];
    }

    getDefaultHolidays(year = 2026) {
        const y = String(year || 2026);
        return {
            [`${y}-01-01`]: "\u0E27\u0E31\u0E19\u0E02\u0E36\u0E49\u0E19\u0E1B\u0E35\u0E43\u0E2B\u0E21\u0E48",
            [`${y}-02-14`]: "\u0E27\u0E31\u0E19\u0E27\u0E32\u0E40\u0E25\u0E19\u0E44\u0E17\u0E19\u0E4C",
            [`${y}-03-03`]: "\u0E27\u0E31\u0E19\u0E21\u0E32\u0E06\u0E1A\u0E39\u0E0A\u0E32",
            [`${y}-04-06`]: "\u0E27\u0E31\u0E19\u0E08\u0E31\u0E01\u0E23\u0E35",
            [`${y}-04-13`]: "\u0E27\u0E31\u0E19\u0E2A\u0E07\u0E01\u0E23\u0E32\u0E19\u0E15\u0E4C",
            [`${y}-04-14`]: "\u0E27\u0E31\u0E19\u0E2A\u0E07\u0E01\u0E23\u0E32\u0E19\u0E15\u0E4C",
            [`${y}-04-15`]: "\u0E27\u0E31\u0E19\u0E2A\u0E07\u0E01\u0E23\u0E32\u0E19\u0E15\u0E4C",
            [`${y}-05-01`]: "\u0E27\u0E31\u0E19\u0E41\u0E23\u0E07\u0E07\u0E32\u0E19\u0E41\u0E2B\u0E48\u0E07\u0E0A\u0E32\u0E15\u0E34",
            [`${y}-05-04`]: "\u0E27\u0E31\u0E19\u0E09\u0E31\u0E15\u0E23\u0E21\u0E07\u0E04\u0E25",
            [`${y}-05-31`]: "\u0E27\u0E31\u0E19\u0E27\u0E34\u0E2A\u0E32\u0E02\u0E1A\u0E39\u0E0A\u0E32",
            [`${y}-06-03`]: "\u0E27\u0E31\u0E19\u0E40\u0E09\u0E25\u0E34\u0E21\u0E1E\u0E23\u0E30\u0E0A\u0E19\u0E21\u0E1E\u0E23\u0E23\u0E29\u0E32\u0E2A\u0E21\u0E40\u0E14\u0E47\u0E08\u0E1E\u0E23\u0E30\u0E1A\u0E23\u0E21\u0E23\u0E32\u0E0A\u0E34\u0E19\u0E35",
            [`${y}-07-28`]: "\u0E27\u0E31\u0E19\u0E40\u0E09\u0E25\u0E34\u0E21\u0E1E\u0E23\u0E30\u0E0A\u0E19\u0E21\u0E1E\u0E23\u0E23\u0E29\u0E32 \u0E23.10",
            [`${y}-07-29`]: "\u0E27\u0E31\u0E19\u0E2D\u0E32\u0E2A\u0E32\u0E2C\u0E2B\u0E1A\u0E39\u0E0A\u0E32",
            [`${y}-07-30`]: "\u0E27\u0E31\u0E19\u0E40\u0E02\u0E49\u0E32\u0E1E\u0E23\u0E23\u0E29\u0E32",
            [`${y}-08-12`]: "\u0E27\u0E31\u0E19\u0E41\u0E21\u0E48\u0E41\u0E2B\u0E48\u0E07\u0E0A\u0E32\u0E15\u0E34",
            [`${y}-10-13`]: "\u0E27\u0E31\u0E19\u0E19\u0E27\u0E21\u0E34\u0E19\u0E17\u0E23\u0E21\u0E2B\u0E32\u0E23\u0E32\u0E0A",
            [`${y}-10-23`]: "\u0E27\u0E31\u0E19\u0E1B\u0E34\u0E22\u0E21\u0E2B\u0E32\u0E23\u0E32\u0E0A",
            [`${y}-12-05`]: "\u0E27\u0E31\u0E19\u0E1E\u0E48\u0E2D\u0E41\u0E2B\u0E48\u0E07\u0E0A\u0E32\u0E15\u0E34",
            [`${y}-12-10`]: "\u0E27\u0E31\u0E19\u0E23\u0E31\u0E10\u0E18\u0E23\u0E23\u0E21\u0E19\u0E39\u0E0D",
            [`${y}-12-31`]: "\u0E27\u0E31\u0E19\u0E2A\u0E34\u0E49\u0E19\u0E1B\u0E35"
        };
    }

    sanitizeCorruptedData() {
        let changed = false;

        const standardHolidays = {
            "01-01": "\u0E27\u0E31\u0E19\u0E02\u0E36\u0E49\u0E19\u0E1B\u0E35\u0E43\u0E2B\u0E21\u0E48",
            "02-14": "\u0E27\u0E31\u0E19\u0E27\u0E32\u0E40\u0E25\u0E19\u0E44\u0E17\u0E19\u0E4C",
            "03-03": "\u0E27\u0E31\u0E19\u0E21\u0E32\u0E06\u0E1A\u0E39\u0E0A\u0E32",
            "04-06": "\u0E27\u0E31\u0E19\u0E08\u0E31\u0E01\u0E23\u0E35",
            "04-13": "\u0E27\u0E31\u0E19\u0E2A\u0E07\u0E01\u0E23\u0E32\u0E19\u0E15\u0E4C",
            "04-14": "\u0E27\u0E31\u0E19\u0E2A\u0E07\u0E01\u0E23\u0E32\u0E19\u0E15\u0E4C",
            "04-15": "\u0E27\u0E31\u0E19\u0E2A\u0E07\u0E01\u0E23\u0E32\u0E19\u0E15\u0E4C",
            "05-01": "\u0E27\u0E31\u0E19\u0E41\u0E23\u0E07\u0E07\u0E32\u0E19\u0E41\u0E2B\u0E48\u0E07\u0E0A\u0E32\u0E15\u0E34",
            "05-04": "\u0E27\u0E31\u0E19\u0E09\u0E31\u0E15\u0E23\u0E21\u0E07\u0E04\u0E25",
            "05-31": "\u0E27\u0E31\u0E19\u0E27\u0E34\u0E2A\u0E32\u0E02\u0E1A\u0E39\u0E0A\u0E32",
            "06-03": "\u0E27\u0E31\u0E19\u0E40\u0E09\u0E25\u0E34\u0E21\u0E1E\u0E23\u0E30\u0E0A\u0E19\u0E21\u0E1E\u0E23\u0E23\u0E29\u0E32\u0E2A\u0E21\u0E40\u0E14\u0E47\u0E08\u0E1E\u0E23\u0E30\u0E1A\u0E23\u0E21\u0E23\u0E32\u0E0A\u0E34\u0E19\u0E35",
            "07-28": "\u0E27\u0E31\u0E19\u0E40\u0E09\u0E25\u0E34\u0E21\u0E1E\u0E23\u0E30\u0E0A\u0E19\u0E21\u0E1E\u0E23\u0E23\u0E29\u0E32 \u0E23.10",
            "07-29": "\u0E27\u0E31\u0E19\u0E2D\u0E32\u0E2A\u0E32\u0E2C\u0E2B\u0E1A\u0E39\u0E0A\u0E32",
            "07-30": "\u0E27\u0E31\u0E19\u0E40\u0E02\u0E49\u0E32\u0E1E\u0E23\u0E23\u0E29\u0E32",
            "08-12": "\u0E27\u0E31\u0E19\u0E41\u0E21\u0E48\u0E41\u0E2B\u0E48\u0E07\u0E0A\u0E32\u0E15\u0E34",
            "10-13": "\u0E27\u0E31\u0E19\u0E19\u0E27\u0E21\u0E34\u0E19\u0E17\u0E23\u0E21\u0E2B\u0E32\u0E23\u0E32\u0E0A",
            "10-23": "\u0E27\u0E31\u0E19\u0E1B\u0E34\u0E22\u0E21\u0E2B\u0E32\u0E23\u0E32\u0E0A",
            "12-05": "\u0E27\u0E31\u0E19\u0E1E\u0E48\u0E2D\u0E41\u0E2B\u0E48\u0E07\u0E0A\u0E32\u0E15\u0E34",
            "12-10": "\u0E27\u0E31\u0E19\u0E23\u0E31\u0E10\u0E18\u0E23\u0E23\u0E21\u0E19\u0E39\u0E0D",
            "12-31": "\u0E27\u0E31\u0E19\u0E2A\u0E34\u0E49\u0E19\u0E1B\u0E35"
        };

        const isMojibake = (str) => {
            if (!str || typeof str !== "string") return false;
            return /[\u00C0-\u00FF]/.test(str) || str.indexOf("\u00E0\u00B8") !== -1 || str.indexOf("\u00E0\u00B9") !== -1 || str.indexOf("\u00C3") !== -1;
        };

        // 1. Sanitize holidays
        if (this.holidays) {
            Object.keys(this.holidays).forEach(k => {
                const val = this.holidays[k];
                if (isMojibake(val)) {
                    const mmdd = k.slice(5);
                    this.holidays[k] = standardHolidays[mmdd] || "\u0E27\u0E31\u0E19\u0E2A\u0E33\u0E04\u0E31\u0E0D";
                    changed = true;
                }
            });
        }

        // 2. Sanitize rosterSchedules publicHolidayNote & remarks
        if (this.rosterSchedules) {
            Object.keys(this.rosterSchedules).forEach(mKey => {
                const roster = this.rosterSchedules[mKey];
                if (roster) {
                    if (isMojibake(roster.publicHolidayNote)) {
                        roster.publicHolidayNote = "";
                        changed = true;
                    }
                    if (isMojibake(roster.remarks)) {
                        roster.remarks = "";
                        changed = true;
                    }
                }
            });
        }

        // 3. Sanitize rosterSymbols
        if (this.rosterSymbols) {
            const defaults = this.getDefaultRosterSymbols();
            Object.keys(this.rosterSymbols).forEach(code => {
                const sym = this.rosterSymbols[code];
                if (sym) {
                    if (isMojibake(sym.name) || isMojibake(sym.timeRange)) {
                        if (defaults[code]) {
                            sym.name = defaults[code].name;
                            sym.timeRange = defaults[code].timeRange;
                        }
                        changed = true;
                    }
                }
            });
        }

        if (changed) {
            this.save();
        }
    }

    init() {
        const savedData = localStorage.getItem(this.STORAGE_KEY);
        if (savedData) {
            try {
                const parsed = JSON.parse(savedData);
                this.shopInfo = parsed.shopInfo || INITIAL_PRESETS.cafe.shopInfo;
                if (this.shopInfo.vatEnabled === undefined) {
                    this.shopInfo.vatEnabled = true;
                }
                if (this.shopInfo.receiptHeaderLogo === undefined) {
                    this.shopInfo.receiptHeaderLogo = null;
                }
                if (this.shopInfo.receiptHeaderLogoWidth === undefined) {
                    this.shopInfo.receiptHeaderLogoWidth = 50;
                }
                if (this.shopInfo.receiptFooterImage === undefined) {
                    this.shopInfo.receiptFooterImage = null;
                }
                if (this.shopInfo.receiptFooterImageWidth === undefined) {
                    this.shopInfo.receiptFooterImageWidth = 50;
                }
                if (this.shopInfo.printerReceipt === undefined) {
                    this.shopInfo.printerReceipt = { type: 'system', name: '\u0E44\u0E14\u0E23\u0E40\u0E27\u0E2D\u0E23\u0E4C\u0E23\u0E30\u0E1A\u0E1A Windows', portName: '' };
                }
                if (this.shopInfo.printerOrder === undefined) {
                    this.shopInfo.printerOrder = { type: 'system', name: '\u0E44\u0E14\u0E23\u0E40\u0E27\u0E2D\u0E23\u0E4C\u0E23\u0E30\u0E1A\u0E1A Windows', portName: '', mode: 'combined' };
                }
                if (this.shopInfo.printerSticker === undefined) {
                    this.shopInfo.printerSticker = {
                        type: 'system',
                        name: 'Xprinter XP-350B',
                        portName: '',
                        orientation: 'landscape',
                        layout: {
                            showShopName: true,
                            showOrderNo: true,
                            showItemName: true,
                            showOptions: true,
                            showPrice: true,
                            showDateTime: true,
                            fontSize: 'medium'
                        }
                    };
                }
                if (!this.shopInfo.paymentMethods || !Array.isArray(this.shopInfo.paymentMethods)) {
                    this.shopInfo.paymentMethods = [
                        { id: "cash", name: "\u0E40\u0E07\u0E34\u0E19\u0E2A\u0E14 (Cash)", icon: "banknote", enabled: true, isSystem: true },
                        { id: "promptpay", name: "\u0E2A\u0E41\u0E01\u0E19 PromptPay", icon: "qr-code", enabled: true, isSystem: true },
                        { id: "card", name: "\u0E1A\u0E31\u0E15\u0E23\u0E40\u0E04\u0E23\u0E14\u0E34\u0E15 / EDC", icon: "credit-card", enabled: true, isSystem: true }
                    ];
                }
                if (!this.shopInfo.promptPayName) {
                    this.shopInfo.promptPayName = "NIMBUS COFFEE";
                }
                this.categories = parsed.categories || INITIAL_PRESETS.cafe.categories;
                if (Array.isArray(parsed.customPages) && parsed.customPages.length > 0) {
                    this.customPages = parsed.customPages;
                } else {
                    try {
                        const backupPages = JSON.parse(localStorage.getItem("NIMBUS_CUSTOM_PAGES_V1") || "null");
                        if (Array.isArray(backupPages) && backupPages.length > 0) this.customPages = backupPages;
                    } catch (e) {}
                }
                this.products = parsed.products || INITIAL_PRESETS.cafe.products;
                if (Array.isArray(parsed.discountPresets)) {
                    this.discountPresets = parsed.discountPresets;
                }
                this.productOptions = parsed.productOptions || INITIAL_PRESETS.cafe.productOptions || [];
                this.orders = parsed.orders || [];
                this.heldBills = parsed.heldBills || this.createDefaultHeldSlots();
                this.members = parsed.members || this.getDefaultMembers();
                this.loyaltySettings = Object.assign(this.loyaltySettings, parsed.loyaltySettings || {});
                this.staffList = parsed.staffList || this.getDefaultStaff();
                this.rosterSchedules = parsed.rosterSchedules || {};
                this.holidays = parsed.holidays || this.getDefaultHolidays(2026);
                this.payrollPayments = parsed.payrollPayments || {};
                this.rosterSettings = Object.assign(this.rosterSettings, parsed.rosterSettings || {});
                this.rosterSymbols = parsed.rosterSymbols || this.getDefaultRosterSymbols();
                const defLeaveCfg = this.getDefaultStaffLeaveSettings();
                const parsedLeaveCfg = parsed.staffLeaveSettings || {};
                this.staffLeaveSettings = {
                    ...defLeaveCfg,
                    ...parsedLeaveCfg,
                    quotas: { ...defLeaveCfg.quotas, ...(parsedLeaveCfg.quotas || {}) },
                    visibleTypes: { ...defLeaveCfg.visibleTypes, ...(parsedLeaveCfg.visibleTypes || {}) },
                    rules: { ...defLeaveCfg.rules, ...(parsedLeaveCfg.rules || {}) }
                };
                this.expenseInvoices = parsed.expenseInvoices || [];
                this.holdingInvoices = parsed.holdingInvoices || [];
                this.vendorProfiles = parsed.vendorProfiles || [];
                this.dailySettlements = parsed.dailySettlements || [];
                this.shopBankAccounts = parsed.shopBankAccounts || this.getDefaultShopBankAccounts();
                this.users = parsed.users || this.getDefaultUsers();
                this.ensureDefaultPinsMigrated();
                this.pinAuditLogs = Array.isArray(parsed.pinAuditLogs) ? parsed.pinAuditLogs : [];
                this.currentUser = parsed.currentUser || this.users.find(u => u.isCurrent) || this.users[0];
                this.accountingEntries = parsed.accountingEntries || [];
                this.orderSequence = parsed.orderSequence || 0;
                this.currentPreset = parsed.currentPreset || "cafe";
                this.theme = parsed.theme || "light";
            } catch (e) {
                console.error("Failed to load POS data, re-initializing preset", e);
                this.loadPreset("cafe");
            }
        } else {
            this.loadPreset("cafe");
        }
        this.sanitizeCorruptedData();
        this.rebuildVendorProfilesFromInvoices();
        this.hydrateImagesFromVault();
    }

    _vaultImageIfChanged(vaultKey, imageData, originalImageData = null) {
        if (!vaultKey || (!imageData && !originalImageData)) return;
        const fp = `${imageData ? imageData.length : 0}:${originalImageData ? originalImageData.length : 0}:${String(imageData || "").slice(0, 24)}`;
        if (this._vaultedFingerprints && this._vaultedFingerprints.get(vaultKey) === fp) return;
        if (this._vaultedFingerprints) this._vaultedFingerprints.set(vaultKey, fp);
        this.saveImageToVault(vaultKey, imageData, originalImageData);
    }

    save(immediate = false) {
        // Notify UI listeners immediately so interactions feel instant
        this.notifyListeners();
        this._pendingSave = true;

        if (immediate) {
            if (this._saveTimer) {
                clearTimeout(this._saveTimer);
                this._saveTimer = null;
            }
            this._flushSaveNow();
            return;
        }

        if (this._saveTimer) clearTimeout(this._saveTimer);
        this._saveTimer = setTimeout(() => {
            this._saveTimer = null;
            this._flushSaveNow();
        }, 150);
    }

    _flushSaveNow() {
        this._pendingSave = false;

        // Offload heavy Base64 images to IndexedDB upfront (deduplicated) so localStorage stays tiny & never freezes/overflows
        const liteHolding = (this.holdingInvoices || []).map(h => {
            if (!h) return h;
            if (h.id && (h.imageData || h.originalImageData)) {
                this._vaultImageIfChanged(String(h.id), h.imageData, h.originalImageData);
                return { ...h, imageData: null, originalImageData: null, hasImage: true };
            }
            return h;
        });

        const liteExpenses = (this.expenseInvoices || []).map(inv => {
            if (!inv) return inv;
            if (inv.id && (inv.imageData || inv.originalImageData)) {
                this._vaultImageIfChanged(String(inv.id), inv.imageData, inv.originalImageData);
                return { ...inv, imageData: null, originalImageData: null, hasImage: true };
            }
            return inv;
        });

        const liteAccounting = (this.accountingEntries || []).map(entry => {
            if (!entry) return entry;
            const eId = entry.uniqueId || entry.id;
            if (eId && typeof entry.imageData === "string" && entry.imageData.length > 4096) {
                this._vaultImageIfChanged(`ACC_${eId}`, entry.imageData, null);
                return { ...entry, imageData: "", hasImage: true };
            }
            return entry;
        });

        const litePayroll = {};
        if (this.payrollPayments && typeof this.payrollPayments === "object") {
            Object.keys(this.payrollPayments).forEach(mKey => {
                const periods = this.payrollPayments[mKey];
                if (!periods || typeof periods !== "object") return;
                litePayroll[mKey] = {};
                Object.keys(periods).forEach(period => {
                    const staffMap = periods[period];
                    if (!staffMap || typeof staffMap !== "object") return;
                    litePayroll[mKey][period] = {};
                    Object.keys(staffMap).forEach(sId => {
                        const p = staffMap[sId];
                        if (p && typeof p.slipImage === "string" && p.slipImage.length > 4096) {
                            this._vaultImageIfChanged(`PAYSLIP_${mKey}_${period}_${sId}`, p.slipImage, null);
                            litePayroll[mKey][period][sId] = { ...p, slipImage: "", hasSlip: true };
                        } else {
                            litePayroll[mKey][period][sId] = p;
                        }
                    });
                });
            });
        }

        const dataToSave = {
            shopInfo: this.shopInfo,
            categories: this.categories,
            customPages: this.getCustomPages(),
            discountPresets: this.getDiscountPresets(),
            products: this.products,
            productOptions: this.productOptions,
            orders: this.orders,
            heldBills: this.heldBills,
            members: this.members,
            loyaltySettings: this.loyaltySettings,
            staffList: this.staffList,
            rosterSchedules: this.rosterSchedules,
            holidays: this.holidays,
            payrollPayments: litePayroll,
            rosterSettings: this.rosterSettings,
            rosterSymbols: this.rosterSymbols,
            staffLeaveSettings: this.staffLeaveSettings,
            expenseInvoices: liteExpenses,
            holdingInvoices: liteHolding,
            vendorProfiles: this.vendorProfiles,
            dailySettlements: this.dailySettlements,
            shopBankAccounts: this.shopBankAccounts,
            users: this.users,
            pinAuditLogs: this.pinAuditLogs || [],
            currentUser: this.currentUser,
            accountingEntries: liteAccounting,
            orderSequence: this.orderSequence,
            currentPreset: this.currentPreset,
            theme: this.theme
        };

        try {
            localStorage.setItem(this.STORAGE_KEY, JSON.stringify(dataToSave));
        } catch (quotaErr) {
            console.warn("localStorage quota warning:", quotaErr);
        }
    }

    // ----------------------------------------------------------------------
    // INDEXEDDB UNLIMITED IMAGE VAULT (FOR HOLDING & MULTI-RECEIPT BATCHES)
    // ----------------------------------------------------------------------
    openImageVaultDB() {
        if (this._idbPromise) return this._idbPromise;
        this._idbPromise = new Promise((resolve) => {
            if (typeof indexedDB === "undefined") {
                resolve(null);
                return;
            }
            try {
                const req = indexedDB.open("SMART_POS_IMAGE_VAULT_V1", 1);
                req.onupgradeneeded = (e) => {
                    const db = e.target.result;
                    if (!db.objectStoreNames.contains("receipt_images")) {
                        db.createObjectStore("receipt_images", { keyPath: "id" });
                    }
                };
                req.onsuccess = (e) => resolve(e.target.result);
                req.onerror = () => resolve(null);
            } catch (err) {
                resolve(null);
            }
        });
        return this._idbPromise;
    }

    async saveImageToVault(id, imageData, originalImageData = null) {
        if (!id || (!imageData && !originalImageData)) return false;
        const db = await this.openImageVaultDB();
        if (!db) return false;
        return new Promise((resolve) => {
            try {
                const tx = db.transaction("receipt_images", "readwrite");
                const store = tx.objectStore("receipt_images");
                store.put({
                    id: String(id),
                    imageData: imageData || null,
                    originalImageData: originalImageData || null,
                    updatedAt: Date.now()
                });
                tx.oncomplete = () => resolve(true);
                tx.onerror = () => resolve(false);
            } catch (e) {
                resolve(false);
            }
        });
    }

    async getImageFromVault(id) {
        if (!id) return null;
        const db = await this.openImageVaultDB();
        if (!db) return null;
        return new Promise((resolve) => {
            try {
                const tx = db.transaction("receipt_images", "readonly");
                const store = tx.objectStore("receipt_images");
                const req = store.get(String(id));
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => resolve(null);
            } catch (e) {
                resolve(null);
            }
        });
    }

    async deleteImageFromVault(id) {
        if (!id) return false;
        const db = await this.openImageVaultDB();
        if (!db) return false;
        return new Promise((resolve) => {
            try {
                const tx = db.transaction("receipt_images", "readwrite");
                tx.objectStore("receipt_images").delete(String(id));
                tx.oncomplete = () => resolve(true);
                tx.onerror = () => resolve(false);
            } catch (e) {
                resolve(false);
            }
        });
    }

    async hydrateImagesFromVault() {
        const db = await this.openImageVaultDB();
        if (!db) return;
        try {
            const tx = db.transaction("receipt_images", "readonly");
            const store = tx.objectStore("receipt_images");
            const req = store.getAll();
            req.onsuccess = () => {
                const records = req.result || [];
                if (!records.length) return;
                const map = new Map();
                records.forEach(r => {
                    if (r && r.id) map.set(String(r.id), r);
                });
                let hydrated = false;
                const markFp = (k, img, orig) => {
                    if (this._vaultedFingerprints) {
                        this._vaultedFingerprints.set(k, `${img ? img.length : 0}:${orig ? orig.length : 0}:${String(img || "").slice(0, 24)}`);
                    }
                };
                (this.holdingInvoices || []).forEach(h => {
                    if (h && h.id && !h.imageData && map.has(String(h.id))) {
                        const v = map.get(String(h.id));
                        if (v.imageData) {
                            h.imageData = v.imageData;
                            h.originalImageData = v.originalImageData || v.imageData;
                            h.hasImage = true;
                            markFp(String(h.id), h.imageData, h.originalImageData);
                            hydrated = true;
                        }
                    }
                });
                (this.expenseInvoices || []).forEach(inv => {
                    if (inv && inv.id && !inv.imageData && map.has(String(inv.id))) {
                        const v = map.get(String(inv.id));
                        if (v.imageData) {
                            inv.imageData = v.imageData;
                            inv.hasImage = true;
                            markFp(String(inv.id), inv.imageData, inv.originalImageData || null);
                            hydrated = true;
                        }
                    }
                });
                (this.accountingEntries || []).forEach(entry => {
                    const eId = entry && (entry.uniqueId || entry.id);
                    const vKey = eId ? `ACC_${eId}` : "";
                    if (vKey && !entry.imageData && map.has(vKey)) {
                        const v = map.get(vKey);
                        if (v.imageData) {
                            entry.imageData = v.imageData;
                            entry.hasImage = true;
                            markFp(vKey, entry.imageData, null);
                            hydrated = true;
                        }
                    }
                });
                if (this.payrollPayments && typeof this.payrollPayments === "object") {
                    Object.keys(this.payrollPayments).forEach(mKey => {
                        const periods = this.payrollPayments[mKey];
                        if (!periods) return;
                        Object.keys(periods).forEach(period => {
                            const staffMap = periods[period];
                            if (!staffMap) return;
                            Object.keys(staffMap).forEach(sId => {
                                const p = staffMap[sId];
                                const vKey = `PAYSLIP_${mKey}_${period}_${sId}`;
                                if (p && !p.slipImage && map.has(vKey)) {
                                    const v = map.get(vKey);
                                    if (v.imageData) {
                                        p.slipImage = v.imageData;
                                        markFp(vKey, p.slipImage, null);
                                        hydrated = true;
                                    }
                                }
                            });
                        });
                    });
                }
                if (hydrated) {
                    this.notifyListeners();
                    if (window.invoiceScanner) {
                        if (typeof window.invoiceScanner.renderHoldingTable === "function") {
                            window.invoiceScanner.renderHoldingTable();
                        }
                        if (typeof window.invoiceScanner.renderHistoryTable === "function") {
                            window.invoiceScanner.renderHistoryTable();
                        }
                    }
                }
            };
        } catch (e) {}
    }

    subscribe(listener) {
        this.listeners.push(listener);
    }

    notifyListeners() {
        this.listeners.forEach(fn => fn(this));
    }

    // ----------------------------------------------------------------------
    // PRESET SWITCHER & RESET
    // ----------------------------------------------------------------------
    loadPreset(presetKey) {
        if (!INITIAL_PRESETS[presetKey]) return;
        const preset = INITIAL_PRESETS[presetKey];
        this.currentPreset = presetKey;
        this.shopInfo = { ...preset.shopInfo };
        this.categories = [ ...preset.categories ];
        this.products = JSON.parse(JSON.stringify(preset.products));
        this.productOptions = preset.productOptions ? JSON.parse(JSON.stringify(preset.productOptions)) : [];
        this.cart = [];
        this.discount = { type: "percent", value: 0 };
        this.appliedDiscounts = [];
        this.members = this.getDefaultMembers();
        this.staffList = this.getDefaultStaff();
        this.holidays = this.getDefaultHolidays(2026);
        this.rosterSymbols = this.getDefaultRosterSymbols();
        this.shopBankAccounts = this.getDefaultShopBankAccounts();
        this.users = this.getDefaultUsers();
        this.currentUser = this.users[0];
        this.heldBills = this.createDefaultHeldSlots();
        this.save();
    }

    resetFactoryDefaults() {
        localStorage.removeItem(this.STORAGE_KEY);
        this.orders = [];
        this.cart = [];
        this.heldBills = this.createDefaultHeldSlots();
        this.loadPreset("cafe");
    }

    restoreData(data) {
        if (!data) return false;
        try {
            if (data.shopInfo) this.shopInfo = data.shopInfo;
            if (data.categories) this.categories = data.categories;
            if (Array.isArray(data.customPages) && data.customPages.length > 0) this.customPages = data.customPages;
            if (Array.isArray(data.discountPresets)) this.discountPresets = data.discountPresets;
            if (data.products) this.products = data.products;
            if (data.productOptions) this.productOptions = data.productOptions;
            if (data.orders) this.orders = data.orders;
            if (data.heldBills) this.heldBills = data.heldBills;
            if (data.members) this.members = data.members;
            if (data.loyaltySettings) this.loyaltySettings = data.loyaltySettings;
            if (data.staffList) this.staffList = data.staffList;
            if (data.rosterSchedules) this.rosterSchedules = data.rosterSchedules;
            if (data.holidays) this.holidays = data.holidays;
            if (data.payrollPayments) this.payrollPayments = data.payrollPayments;
            if (data.rosterSettings) this.rosterSettings = data.rosterSettings;
            if (data.rosterSymbols) this.rosterSymbols = data.rosterSymbols;
            if (data.expenseInvoices) this.expenseInvoices = data.expenseInvoices;
            if (data.dailySettlements) this.dailySettlements = data.dailySettlements;
            if (data.shopBankAccounts) this.shopBankAccounts = data.shopBankAccounts;
            if (data.users) this.users = data.users;
            if (data.currentUser) this.currentUser = data.currentUser;
            if (data.accountingEntries) this.accountingEntries = data.accountingEntries;
            if (data.orderSequence !== undefined) this.orderSequence = data.orderSequence;
            this.save();
            return true;
        } catch (e) {
            console.error("Restore Data Error:", e);
            return false;
        }
    }

    // ----------------------------------------------------------------------
    // CART OPERATIONS & OPTIONS
    // ----------------------------------------------------------------------
    _buildOptionsKey(selectedOptions = []) {
        return JSON.stringify(
            (selectedOptions || [])
                .map(o => ({
                    g: String(o.groupId || o.groupName || ""),
                    c: String(o.choiceId || o.choiceName || "")
                }))
                .sort((a, b) => (a.g + "::" + a.c).localeCompare(b.g + "::" + b.c))
        );
    }

    _findCartIndex(cartIndexOrId) {
        if (typeof cartIndexOrId === "number" && cartIndexOrId >= 0 && cartIndexOrId < this.cart.length) {
            return cartIndexOrId;
        }
        const key = String(cartIndexOrId || "");
        let idx = this.cart.findIndex(item => item && item.cartItemId && String(item.cartItemId) === key);
        if (idx === -1) {
            idx = this.cart.findIndex(item => item && item.product && String(item.product.id) === key);
        }
        return idx;
    }

    getItemUnitPrice(productOrCartItem, selectedOptions = null) {
        if (!productOrCartItem) return 0;
        const isCartItem = Boolean(productOrCartItem.product && typeof productOrCartItem.product === "object");
        const product = isCartItem ? productOrCartItem.product : productOrCartItem;
        const opts = selectedOptions !== null ? selectedOptions : (isCartItem ? (productOrCartItem.selectedOptions || []) : []);

        let base = Number(product.price || 0);
        if (opts && Array.isArray(opts)) {
            opts.forEach(opt => {
                const extra = opt.priceExtra !== undefined ? opt.priceExtra : (opt.priceDelta !== undefined ? opt.priceDelta : 0);
                base += Number(extra || 0);
            });
        }
        return base;
    }

    addToCart(productId, selectedOptions = [], qtyToAdd = 1) {
        const product = this.products.find(p => p.id === productId);
        if (!product || product.isActive === false) return false;
        const hasStockLimit = !product.unlimitedStock && product.stock !== undefined && product.stock !== null;
        if (hasStockLimit && product.stock <= 0) return false;

        const addQty = Math.max(1, Number(qtyToAdd) || 1);
        const normOptions = Array.isArray(selectedOptions) ? selectedOptions : [];
        const optionsKey = this._buildOptionsKey(normOptions);

        const cartItem = this.cart.find(item => {
            if (!item || !item.product || item.product.id !== productId) return false;
            return this._buildOptionsKey(item.selectedOptions || []) === optionsKey;
        });

        if (cartItem) {
            const curQty = Number(cartItem.qty !== undefined ? cartItem.qty : (cartItem.quantity || 1));
            const nextQty = curQty + addQty;
            if (hasStockLimit && nextQty > product.stock) return false;
            cartItem.qty = nextQty;
            cartItem.quantity = nextQty;
        } else {
            if (hasStockLimit && addQty > product.stock) return false;
            const unitPrice = this.getItemUnitPrice(product, normOptions);
            this.cart.push({
                cartItemId: `ci_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                product: { ...product },
                qty: addQty,
                quantity: addQty,
                selectedOptions: normOptions,
                unitPrice: unitPrice
            });
        }
        this.save();
        return true;
    }

    updateCartQty(cartIndexOrId, deltaOrQty) {
        const isNumericIndex = typeof cartIndexOrId === "number";
        const idx = this._findCartIndex(cartIndexOrId);
        if (idx < 0 || idx >= this.cart.length) return false;

        const item = this.cart[idx];
        const product = this.products.find(p => p.id === item.product.id);
        const curQty = Number(item.qty !== undefined ? item.qty : (item.quantity || 1));
        // When called with cartItemId string (from app.js), 2nd arg is a delta (-1 or +1).
        // When called with numeric index, 2nd arg is the absolute new quantity.
        const nextQty = isNumericIndex ? Number(deltaOrQty) : (curQty + Number(deltaOrQty));

        if (nextQty <= 0) {
            this.removeFromCart(idx);
            return true;
        }
        if (product && !product.unlimitedStock && product.stock !== undefined && product.stock !== null && nextQty > product.stock) {
            return false;
        }
        item.qty = nextQty;
        item.quantity = nextQty;
        this.save();
        return true;
    }

    updateCartItemOptionsAndQty(cartIndexOrId, newOptions, newQty) {
        const idx = this._findCartIndex(cartIndexOrId);
        if (idx < 0 || idx >= this.cart.length) return false;
        const item = this.cart[idx];
        const product = this.products.find(p => p.id === item.product.id);
        if (!product) return false;

        const nextQty = Number(newQty || 0);
        if (nextQty <= 0) {
            this.removeFromCart(idx);
            return true;
        }
        if (!product.unlimitedStock && product.stock !== undefined && product.stock !== null && nextQty > product.stock) return false;

        item.selectedOptions = Array.isArray(newOptions) ? newOptions : [];
        item.unitPrice = this.getItemUnitPrice(product, item.selectedOptions);
        item.qty = nextQty;
        item.quantity = nextQty;
        this.save();
        return true;
    }

    removeFromCart(cartIndexOrId) {
        const idx = this._findCartIndex(cartIndexOrId);
        if (idx >= 0 && idx < this.cart.length) {
            this.cart.splice(idx, 1);
            this.save();
        }
    }

    clearCart() {
        this.cart = [];
        this.discount = { type: "percent", value: 0 };
        this.appliedDiscounts = [];
        this.isRedeemingPoints = false;
        this.redeemedCartItemId = null;
        this.save();
    }

    // ----------------------------------------------------------------------
    // HELD BILLS (\u0E1E\u0E31\u0E01\u0E1A\u0E34\u0E25 / \u0E2A\u0E25\u0E31\u0E1A\u0E1A\u0E34\u0E25)
    // ----------------------------------------------------------------------
    holdCartToSlot(slotId) {
        if (!this.heldBills) this.heldBills = this.createDefaultHeldSlots();
        const slot = this.heldBills.find(s => s.id === slotId);
        if (!slot) return false;

        slot.isHeld = true;
        slot.cart = JSON.parse(JSON.stringify(this.cart));
        slot.discount = JSON.parse(JSON.stringify(this.discount));
        slot.orderType = this.orderType;
        slot.timestamp = new Date().toISOString();
        slot.member = this.cartMember ? JSON.parse(JSON.stringify(this.cartMember)) : null;

        this.clearCart();
        this.clearCartMember();
        this.save();
        return true;
    }

    resumeHeldBill(slotId) {
        if (!this.heldBills) return false;
        const slot = this.heldBills.find(s => s.id === slotId);
        if (!slot || !slot.isHeld) return false;

        this.cart = JSON.parse(JSON.stringify(slot.cart || []));
        this.discount = JSON.parse(JSON.stringify(slot.discount || { type: "percent", value: 0 }));
        this.orderType = slot.orderType || "dine-in";
        this.cartMember = slot.member || null;

        slot.isHeld = false;
        slot.cart = [];
        slot.discount = { type: "percent", value: 0 };
        slot.timestamp = null;
        slot.member = null;

        this.save();
        return true;
    }

    clearHeldSlot(slotId) {
        if (!this.heldBills) return false;
        const slot = this.heldBills.find(s => s.id === slotId);
        if (!slot) return false;
        slot.isHeld = false;
        slot.cart = [];
        slot.discount = { type: "percent", value: 0 };
        slot.timestamp = null;
        slot.member = null;
        this.save();
        return true;
    }

    updateSlotName(slotId, newName) {
        if (!this.heldBills) return false;
        const slot = this.heldBills.find(s => s.id === slotId);
        if (!slot) return false;
        slot.name = (newName || "").trim() || ("\u0E1A\u0E34\u0E25 " + slot.number);
        this.save();
        return true;
    }

    addHeldSlot(customName = "") {
        if (!this.heldBills) this.heldBills = this.createDefaultHeldSlots();
        const maxNum = this.heldBills.reduce((max, s) => Math.max(max, s.number || 0), 0);
        const nextNum = maxNum + 1;
        const newSlot = {
            id: "slot_" + Date.now(),
            number: nextNum,
            name: customName.trim() || ("\u0E1A\u0E34\u0E25 " + nextNum),
            isHeld: false,
            cart: [],
            discount: { type: "percent", value: 0 },
            orderType: "dine-in",
            timestamp: null
        };
        this.heldBills.push(newSlot);
        this.save();
        return newSlot;
    }

    deleteHeldSlot(slotId) {
        if (!this.heldBills) return false;
        if (this.heldBills.length <= 1) return false;
        this.heldBills = this.heldBills.filter(s => s.id !== slotId);
        this.save();
        return true;
    }

    reorderHeldSlots(fromIndexOrSlots, toIndex) {
        if (Array.isArray(fromIndexOrSlots)) {
            this.heldBills = fromIndexOrSlots;
            this.save();
            return;
        }
        if (
            typeof fromIndexOrSlots === "number" &&
            typeof toIndex === "number" &&
            Array.isArray(this.heldBills) &&
            fromIndexOrSlots >= 0 && fromIndexOrSlots < this.heldBills.length &&
            toIndex >= 0 && toIndex < this.heldBills.length
        ) {
            const [moved] = this.heldBills.splice(fromIndexOrSlots, 1);
            this.heldBills.splice(toIndex, 0, moved);
            this.save();
        }
    }

    // ----------------------------------------------------------------------
    // TOTALS & CALCULATIONS
    // ----------------------------------------------------------------------
    getCartTotals() {
        const subtotal = this.cart.reduce((sum, item) => {
            const price = this.getItemUnitPrice(item);
            const qty = Number(item.qty !== undefined ? item.qty : (item.quantity || 1));
            return sum + (price * qty);
        }, 0);

        let discountAmount = 0;
        const appliedList = Array.isArray(this.appliedDiscounts) ? this.appliedDiscounts : [];
        if (appliedList.length > 0) {
            appliedList.forEach(d => {
                if (!d) return;
                if (d.type === "percent") {
                    discountAmount += (subtotal * Number(d.value || 0)) / 100;
                } else {
                    discountAmount += Number(d.value || 0);
                }
            });
        } else if (this.discount && Number(this.discount.value || 0) > 0) {
            if (this.discount.type === "percent") {
                discountAmount = (subtotal * Number(this.discount.value || 0)) / 100;
            } else {
                discountAmount = Number(this.discount.value || 0);
            }
        }

        // Loyalty points discount (supports per-item redemption on a selected menu in the cart!)
        const eligibleRedeemCount = this.cart.length;
        let redeemDiscountAmount = 0;
        if (this.isRedeemingPoints && this.cartMember && this.cart.length > 0) {
            const maxRedeemVal = Number(this.loyaltySettings.redeemDiscount || 70);
            if (this.redeemedCartItemId) {
                const targetItem = this.cart.find(it => (it.cartItemId || it.product.id) === this.redeemedCartItemId);
                if (targetItem) {
                    const lineTotal = this.getItemUnitPrice(targetItem) * Number(targetItem.qty !== undefined ? targetItem.qty : (targetItem.quantity || 1));
                    redeemDiscountAmount = Math.min(maxRedeemVal, lineTotal);
                } else {
                    // Target item removed from cart -> auto-clear redemption
                    this.redeemedCartItemId = null;
                    this.isRedeemingPoints = false;
        this.redeemedCartItemId = null;
                }
            } else {
                redeemDiscountAmount = Math.min(maxRedeemVal, subtotal);
            }
            discountAmount += redeemDiscountAmount;
        }

        discountAmount = Math.min(discountAmount, subtotal);
        const afterDiscount = Math.max(0, subtotal - discountAmount);

        let vatAmount = 0;
        let grandTotal = afterDiscount;
        const vatRateVal = this.shopInfo.vatEnabled ? Number(this.shopInfo.vatRate || 7) : 0;

        if (this.shopInfo.vatEnabled) {
            const rate = vatRateVal / 100;
            if (this.shopInfo.vatIncluded) {
                vatAmount = afterDiscount - (afterDiscount / (1 + rate));
                grandTotal = afterDiscount;
            } else {
                vatAmount = afterDiscount * rate;
                grandTotal = afterDiscount + vatAmount;
            }
        }

        const totalQty = this.cart.reduce((sum, item) => sum + Number(item.qty !== undefined ? item.qty : (item.quantity || 1)), 0);

        return {
            subtotal,
            discountAmount,
            redeemDiscountAmount,
            eligibleRedeemCount,
            afterDiscount,
            vatAmount,
            vatRate: vatRateVal,
            grandTotal,
            itemCount: totalQty,
            totalItemCount: totalQty
        };
    }

    // ----------------------------------------------------------------------
    // ORDER SEQUENCE & ORDER CREATION
    // ----------------------------------------------------------------------
    getOrderSequence() {
        return this.orderSequence || 0;
    }

    setOrderSequence(seq) {
        this.orderSequence = Number(seq) || 0;
        this.save();
    }

    resetOrderSequence() {
        this.orderSequence = 0;
        this.save();
    }

    generateNextOrderId() {
        this.orderSequence = ((this.orderSequence || 0) + 1) % 1000000;
        this.save();
        const userCode = (this.currentUser && this.currentUser.userCode) ? this.currentUser.userCode : "AA";
        const seqStr = String(this.orderSequence).padStart(6, "0");
        return `${userCode}-${seqStr}`;
    }

    createOrder(paymentDataOrMethod = {}, tenderedArg = undefined, changeArg = undefined) {
        if (this.cart.length === 0) return null;
        const totals = this.getCartTotals();
        const orderId = this.generateNextOrderId();

        // Support BOTH createOrder({ method, amountReceived, change }) AND createOrder(method, tendered, change)
        let paymentData = {};
        if (typeof paymentDataOrMethod === "string") {
            paymentData = {
                method: paymentDataOrMethod,
                amountReceived: tenderedArg !== undefined ? Number(tenderedArg) : totals.grandTotal,
                change: changeArg !== undefined ? Number(changeArg) : 0
            };
        } else if (paymentDataOrMethod && typeof paymentDataOrMethod === "object") {
            paymentData = paymentDataOrMethod;
        }

        const currentUser = this.getCurrentUser();
        const username = currentUser ? currentUser.username : "Cashier";
        const receivedVal = Number(paymentData.amountReceived !== undefined ? paymentData.amountReceived : (paymentData.tendered !== undefined ? paymentData.tendered : totals.grandTotal));
        const changeVal = Number(paymentData.change !== undefined ? paymentData.change : Math.max(0, receivedVal - totals.grandTotal));

        // Normalize saved items with BOTH flat fields (for Receipt/Stickers/Edit Bill) AND nested product object
        const normalizedItems = this.cart.map(item => {
            const p = item.product || {};
            const unitPrice = this.getItemUnitPrice(item);
            const qty = Number(item.qty !== undefined ? item.qty : (item.quantity || 1));
            const opts = Array.isArray(item.selectedOptions) ? JSON.parse(JSON.stringify(item.selectedOptions)) : [];
            return {
                id: p.id || item.id || "",
                sku: p.sku || item.sku || "",
                name: p.name || item.name || "สินค้า",
                price: unitPrice,
                unitPrice: unitPrice,
                qty: qty,
                quantity: qty,
                total: unitPrice * qty,
                selectedOptions: opts,
                product: JSON.parse(JSON.stringify(p))
            };
        });

        const pointsRedeemed = this.isRedeemingPoints ? Number(this.loyaltySettings.redeemPoints || 0) : 0;
        const prevMemberPoints = this.cartMember ? Number(this.cartMember.points || 0) : 0;

        const order = {
            id: orderId,
            items: normalizedItems,
            totals: totals,
            discount: { ...this.discount },
            orderType: this.orderType,
            shopSnapshot: { ...this.shopInfo },
            payment: {
                method: paymentData.method || "cash",
                tendered: receivedVal,
                amountReceived: receivedVal,
                change: changeVal,
                reference: paymentData.reference || ""
            },
            status: "completed",
            username: username,
            userId: currentUser ? currentUser.id : "user_owner",
            userCode: currentUser ? currentUser.userCode : "AA",
            timestamp: new Date().toISOString(),
            member: this.cartMember ? { ...this.cartMember, previousPoints: prevMemberPoints, pointsEarned: 0, pointsRedeemed: pointsRedeemed, currentPoints: prevMemberPoints } : null,
            pointsEarned: 0,
            pointsRedeemed: pointsRedeemed,
            notes: paymentData.notes || ""
        };

        // Deduct inventory stock (skip unlimitedStock products)
        normalizedItems.forEach(item => {
            const product = this.products.find(p => p.id === item.id);
            if (product && !product.unlimitedStock && product.stock !== undefined && product.stock !== null) {
                product.stock = Math.max(0, product.stock - item.qty);
            }
        });

        // Award points if member attached
        if (this.cartMember && this.loyaltySettings.enabled) {
            let pts = 0;
            if (this.loyaltySettings.calcMode === "item") {
                const totalItems = totals.itemCount;
                pts = Math.floor(totalItems / Number(this.loyaltySettings.itemsPerPoint || 1));
            } else {
                pts = Math.floor(totals.grandTotal / Number(this.loyaltySettings.amountPerPoint || 50));
            }
            order.pointsEarned = pts;

            const member = this.members.find(m => m.id === this.cartMember.id);
            const newPoints = Math.max(0, (member ? (member.points || 0) : prevMemberPoints) + pts - order.pointsRedeemed);
            if (member) {
                member.points = newPoints;
                member.lastVisit = new Date().toISOString();
                member.visitCount = (member.visitCount || 0) + 1;
            }
            if (order.member) {
                order.member.pointsEarned = pts;
                order.member.pointsRedeemed = order.pointsRedeemed;
                order.member.previousPoints = prevMemberPoints;
                order.member.currentPoints = newPoints;
                order.member.points = newPoints;
            }
        }

        this.orders.unshift(order);
        this.clearCart();
        this.clearCartMember();
        this.save();
        return order;
    }

    cancelOrder(orderId, reason = "") {
        const order = this.orders.find(o => o.id === orderId);
        if (!order || order.status === "cancelled") return false;

        // Restore inventory stock
        if (order.items && Array.isArray(order.items)) {
            order.items.forEach(item => {
                if (item.isDeleted) return;
                const prodId = item.id || (item.product && item.product.id);
                const qty = Number(item.qty !== undefined ? item.qty : (item.quantity || 0));
                const product = this.products.find(p => p.id === prodId);
                if (product && !product.unlimitedStock && product.stock !== undefined && product.stock !== null) {
                    product.stock += qty;
                }
            });
        }

        // Revert loyalty points
        if (order.member && this.members) {
            const member = this.members.find(m => m.id === order.member.id);
            if (member) {
                member.points = Math.max(0, (member.points || 0) - (order.pointsEarned || 0) + (order.pointsRedeemed || 0));
            }
        }

        order.status = "cancelled";
        order.cancelReason = reason;
        order.cancelledAt = new Date().toISOString();
        this.save();
        return true;
    }

    deleteOrder(orderId) {
        const initialLen = this.orders.length;
        this.orders = this.orders.filter(o => o.id !== orderId);
        if (this.orders.length !== initialLen) {
            this.save();
            return true;
        }
        return false;
    }

    updateOrderItems(orderId, updatedItems, noteOrTotals = null, actionType = "edit", newPaymentMethod = null) {
        const order = this.orders.find(o => o.id === orderId);
        if (!order || order.status === "cancelled") return false;

        const clonedItems = JSON.parse(JSON.stringify(updatedItems || [])).map(item => {
            const qty = Number(item.qty !== undefined ? item.qty : (item.quantity || 1));
            const price = Number(item.price !== undefined ? item.price : (item.unitPrice || 0));
            return {
                ...item,
                qty,
                quantity: qty,
                price,
                unitPrice: price,
                total: price * qty
            };
        });

        // Resolve whether 3rd arg is a totals object or a string audit note (app.js passes note string + actionType + paymentMethod)
        let computedTotals = null;
        let auditNote = "";
        let resolvedPaymentMethod = newPaymentMethod;

        if (noteOrTotals && typeof noteOrTotals === "object" && noteOrTotals.grandTotal !== undefined) {
            computedTotals = { ...noteOrTotals };
            if (typeof actionType === "string" && !newPaymentMethod && actionType !== "edit") {
                resolvedPaymentMethod = actionType;
            }
        } else {
            auditNote = typeof noteOrTotals === "string" ? noteOrTotals : "";
            const activeItems = clonedItems.filter(it => !it.isDeleted);
            const subtotal = activeItems.reduce((sum, it) => sum + (it.price * it.qty), 0);
            let discountAmount = 0;
            if (order.totals && order.totals.discountAmount > 0 && order.totals.subtotal > 0) {
                const ratio = subtotal / order.totals.subtotal;
                discountAmount = Math.round(order.totals.discountAmount * ratio * 100) / 100;
            }
            const afterDiscount = Math.max(0, subtotal - discountAmount);
            const vatRate = (order.totals && order.totals.vatRate !== undefined)
                ? Number(order.totals.vatRate || 0)
                : (this.shopInfo.vatEnabled ? Number(this.shopInfo.vatRate || 7) : 0);
            const vatAmount = vatRate > 0 ? Math.round((afterDiscount * vatRate / 100) * 100) / 100 : 0;
            const grandTotal = Math.round((afterDiscount + vatAmount) * 100) / 100;
            const totalQty = activeItems.reduce((sum, it) => sum + it.qty, 0);
            computedTotals = {
                subtotal,
                discountAmount,
                afterDiscount,
                vatAmount,
                vatRate,
                grandTotal,
                itemCount: totalQty,
                totalItemCount: totalQty
            };
        }

        // Audit log
        if (!order.editHistory) order.editHistory = [];
        order.editHistory.push({
            editedAt: new Date().toISOString(),
            byUser: this.getCurrentUser() ? this.getCurrentUser().username : "Cashier",
            action: typeof actionType === "string" ? actionType : "edit",
            note: auditNote,
            oldTotals: { ...order.totals },
            newTotals: { ...computedTotals }
        });

        order.items = clonedItems;
        order.totals = computedTotals;
        if (resolvedPaymentMethod && order.payment) {
            order.payment.method = resolvedPaymentMethod;
        }
        order.isEdited = true;
        order.lastEditedAt = new Date().toISOString();
        this.save();
        return true;
    }

    // ----------------------------------------------------------------------
    // PRODUCTS & CATEGORIES & OPTIONS
    // ----------------------------------------------------------------------
    triggerMasterSync(type) {
        if (typeof window === "undefined" || !window.posGoogleSync || !window.posGoogleSync.isConfigured()) return;
        if (!this._syncTimers) this._syncTimers = {};
        if (this._syncTimers[type]) clearTimeout(this._syncTimers[type]);

        this._syncTimers[type] = setTimeout(async () => {
            try {
                if (type === 'members') {
                    await window.posGoogleSync.syncMembers(this.members);
                } else if (type === 'products') {
                    await window.posGoogleSync.syncProducts(this.products, this.categories);
                    try {
                        if (typeof BroadcastChannel !== "undefined") {
                            const ch = new BroadcastChannel("nimbus_pos_realtime_catalog");
                            ch.postMessage({ type: "products_updated", ts: Date.now() });
                            ch.close();
                        }
                    } catch (bcErr) {}
                } else if (type === 'options') {
                    await window.posGoogleSync.syncProductOptions(this.productOptions);
                } else if (type === 'staff') {
                    await window.posGoogleSync.syncStaffAndBanks(this.staffList, this.shopBankAccounts);
                }
            } catch (err) {
                console.warn(`[AutoSync] Background sync for ${type} to Google Sheets failed:`, err);
            }
        }, 1200);
    }

    saveProduct(product) {
        if (!this.products) this.products = [];
        if (!product.id) {
            product.id = "prod_" + Date.now();
        }
        const idx = this.products.findIndex(p => p.id === product.id);
        if (idx >= 0) {
            this.products[idx] = { ...this.products[idx], ...product };
        } else {
            this.products.push(product);
        }
        this.save();
        this.triggerMasterSync('products');
        return product;
    }

    deleteProduct(productId) {
        if (!this.products) return false;
        this.products = this.products.filter(p => p.id !== productId);
        this.save();
        this.triggerMasterSync('products');
        return true;
    }

    duplicateProduct(productId) {
        if (!this.products) return null;
        const src = this.products.find(p => p.id === productId);
        if (!src) return null;
        const copy = JSON.parse(JSON.stringify(src));
        copy.id = "prod_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5);
        copy.name = `${src.name} (สำเนา)`;
        copy.sku = "";
        this.products.push(copy);

        // Also copy explicit Option Group bindings
        if (Array.isArray(this.productOptions)) {
            this.productOptions.forEach(grp => {
                if (Array.isArray(grp.applicableProducts) && grp.applicableProducts.includes(src.id)) {
                    if (!grp.applicableProducts.includes(copy.id)) {
                        grp.applicableProducts.push(copy.id);
                    }
                }
            });
        }
        this.save();
        this.triggerMasterSync('products');
        this.triggerMasterSync('options');
        return copy;
    }

    getOptionGroupsForProduct(product) {
        if (!product || !this.productOptions) return [];
        return this.productOptions.filter(group => {
            const matchCat = group.applicableCategories && group.applicableCategories.includes(product.category);
            const matchProd = group.applicableProducts && group.applicableProducts.includes(product.id);
            return matchCat || matchProd;
        });
    }

    saveProductOptionGroup(groupData) {
        if (!this.productOptions) this.productOptions = [];
        if (groupData.id) {
            const index = this.productOptions.findIndex(g => g.id === groupData.id);
            if (index !== -1) {
                this.productOptions[index] = { ...this.productOptions[index], ...groupData };
            }
        } else {
            const newGroup = {
                id: "opt_" + Date.now(),
                name: groupData.name || "กลุ่มตัวเลือก",
                allowMultiple: !!groupData.allowMultiple,
                choices: groupData.choices || [],
                applicableCategories: groupData.applicableCategories || [],
                applicableProducts: groupData.applicableProducts || []
            };
            this.productOptions.push(newGroup);
        }
        this.save();
        this.triggerMasterSync('options');
    }

    deleteProductOptionGroup(groupId) {
        if (!this.productOptions) return false;
        this.productOptions = this.productOptions.filter(g => g.id !== groupId);
        this.save();
        this.triggerMasterSync('options');
        return true;
    }

    // ----------------------------------------------------------------------
    // MEMBERS & LOYALTY
    // ----------------------------------------------------------------------
    getMembers() {
        if (!this.members || this.members.length === 0) {
            this.members = this.getDefaultMembers();
            this.save();
        }
        return this.members;
    }

    searchMembers(query) {
        const raw = (query || "").trim();
        if (!raw) return [];
        const qLower = raw.toLowerCase();
        const qDigits = raw.replace(/\D/g, "");
        return this.getMembers().filter(m => {
            const nameMatch = m.name && m.name.toLowerCase().includes(qLower);
            const phoneRaw = String(m.phone || "");
            const phoneDigits = phoneRaw.replace(/\D/g, "");
            const phoneMatch = phoneRaw.toLowerCase().includes(qLower) || (qDigits.length > 0 && phoneDigits.includes(qDigits));
            return nameMatch || phoneMatch;
        });
    }

    // ----------------------------------------------------------------------
    // CUSTOM POS PAGES (8 columns x 4 rows = 32 slots MAX per page)
    // ----------------------------------------------------------------------
    getCustomPages() {
        if (!Array.isArray(this.customPages) || this.customPages.length === 0) {
            this.customPages = [{ id: "page_1", name: "หน้าเปล่า 1", slots: Array(32).fill(null) }];
        this.discountPresets = [
            { id: "disc_1", name: "ส่วนลด 10%", type: "percent", value: 10, enabled: true },
            { id: "disc_2", name: "ส่วนลด ฿20", type: "fixed", value: 20, enabled: true },
            { id: "disc_3", name: "ส่วนลดพนักงาน 50%", type: "percent", value: 50, enabled: true }
        ];
        }
        // Strictly enforce 32 slots per page (8 x 4)
        this.customPages.forEach(p => {
            if (!Array.isArray(p.slots)) p.slots = Array(32).fill(null);
            if (p.slots.length < 32) {
                while (p.slots.length < 32) p.slots.push(null);
            } else if (p.slots.length > 32) {
                p.slots = p.slots.slice(0, 32);
            }
        });
        return this.customPages;
    }

    _persistCustomPagesNow() {
        try {
            localStorage.setItem("NIMBUS_CUSTOM_PAGES_V1", JSON.stringify(this.getCustomPages()));
        } catch (e) {}
        this._flushSaveNow();
        this.notifyListeners();
    }

    addCustomPage(customName = "") {
        const pages = this.getCustomPages();
        const nextNum = pages.length + 1;
        const page = {
            id: "page_" + Date.now() + "_" + nextNum,
            name: (customName || "").trim() || `หน้าเปล่า ${nextNum}`,
            slots: Array(32).fill(null)
        };
        pages.push(page);
        this._persistCustomPagesNow();
        return page;
    }

    renameCustomPage(pageId, newName) {
        const clean = (newName || "").trim();
        if (!clean) return false;
        const page = this.getCustomPages().find(p => p.id === pageId);
        if (!page) return false;
        page.name = clean;
        this._persistCustomPagesNow();
        return true;
    }

    deleteCustomPage(pageId) {
        const pages = this.getCustomPages();
        if (pages.length <= 1) return false;
        this.customPages = pages.filter(p => p.id !== pageId);
        this._persistCustomPagesNow();
        return true;
    }

    setCustomPageSlot(pageId, slotIndex, productId = null) {
        const idx = Number(slotIndex);
        if (isNaN(idx) || idx < 0 || idx >= 32) return false; // Strictly max 32 slots (8x4)
        const page = this.getCustomPages().find(p => p.id === pageId);
        if (!page) return false;
        page.slots[idx] = productId ? String(productId) : null;
        this._persistCustomPagesNow();
        return true;
    }

    swapCustomPageSlots(pageId, fromIndex, toIndex) {
        const a = Number(fromIndex);
        const b = Number(toIndex);
        if (isNaN(a) || isNaN(b) || a < 0 || a >= 32 || b < 0 || b >= 32 || a === b) return false;
        const page = this.getCustomPages().find(p => p.id === pageId);
        if (!page) return false;
        const tmp = page.slots[a];
        page.slots[a] = page.slots[b];
        page.slots[b] = tmp;
        this._persistCustomPagesNow();
        return true;
    }

    // ----------------------------------------------------------------------
    // CATEGORY & DISCOUNT PRESET MANAGEMENT
    // ----------------------------------------------------------------------
    saveCategory(catData) {
        if (!Array.isArray(this.categories)) this.categories = [{ id: "cat_all", name: "ทั้งหมด", icon: "grid" }];
        const cleanName = String(catData.name || "").trim();
        if (!cleanName) return null;
        if (catData.id) {
            const idx = this.categories.findIndex(c => c.id === catData.id);
            if (idx >= 0) {
                this.categories[idx] = {
                    ...this.categories[idx],
                    name: cleanName,
                    color: catData.color !== undefined ? catData.color : (this.categories[idx].color || ""),
                    image: catData.image !== undefined ? catData.image : (this.categories[idx].image || "")
                };
                this._flushSaveNow();
                this.notifyListeners();
                return this.categories[idx];
            }
        }
        const newCat = {
            id: "cat_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
            name: cleanName,
            color: catData.color || "",
            image: catData.image || ""
        };
        this.categories.push(newCat);
        this._flushSaveNow();
        this.notifyListeners();
        return newCat;
    }

    deleteCategory(catId) {
        if (!catId || catId === "cat_all") return false;
        this.categories = (this.categories || []).filter(c => c.id !== catId);
        // Move products in deleted category to cat_uncategorized
        const hasOrphans = (this.products || []).some(p => p.category === catId);
        if (hasOrphans) {
            if (!this.categories.some(c => c.id === "cat_uncategorized")) {
                this.categories.push({ id: "cat_uncategorized", name: "ไม่ระบุหมวดหมู่" });
            }
            (this.products || []).forEach(p => {
                if (p.category === catId) p.category = "cat_uncategorized";
            });
        }
        // Clear any custom page slots referencing this deleted category
        this.getCustomPages().forEach(pg => {
            pg.slots = pg.slots.map(s => (s === `catref:${catId}` ? null : s));
        });
        this._persistCustomPagesNow();
        return true;
    }

    getDiscountPresets() {
        if (!Array.isArray(this.discountPresets)) {
            this.discountPresets = [];
        }
        return this.discountPresets;
    }

    saveDiscountPreset(preset) {
        const list = this.getDiscountPresets();
        const cleanName = String(preset.name || "").trim();
        if (!cleanName) return null;
        const obj = {
            id: preset.id || ("disc_" + Date.now() + "_" + Math.floor(Math.random() * 1000)),
            name: cleanName,
            type: preset.type === "fixed" ? "fixed" : "percent",
            value: Math.max(0, Number(preset.value) || 0),
            enabled: preset.enabled !== false
        };
        const idx = list.findIndex(d => d.id === obj.id);
        if (idx >= 0) list[idx] = obj;
        else list.push(obj);
        this._flushSaveNow();
        this.notifyListeners();
        return obj;
    }

    deleteDiscountPreset(id) {
        this.discountPresets = this.getDiscountPresets().filter(d => d.id !== id);
        this._flushSaveNow();
        this.notifyListeners();
        return true;
    }

    setDiscount(typeOrObj, value = 0, name = "") {
        const type = (typeOrObj && typeof typeOrObj === "object")
            ? (typeOrObj.type === "fixed" ? "fixed" : "percent")
            : (typeOrObj === "fixed" ? "fixed" : "percent");
        const val = (typeOrObj && typeof typeOrObj === "object")
            ? Math.max(0, Number(typeOrObj.value) || 0)
            : Math.max(0, Number(value) || 0);
        const label = (typeOrObj && typeof typeOrObj === "object" && typeOrObj.name)
            ? String(typeOrObj.name)
            : (name || (type === "percent" ? `ส่วนลด ${val}%` : `ส่วนลด ฿${val.toLocaleString()}`));
        const presetId = (typeOrObj && typeof typeOrObj === "object" && typeOrObj.id) ? String(typeOrObj.id) : "";

        if (!Array.isArray(this.appliedDiscounts)) this.appliedDiscounts = [];
        if (val <= 0) {
            this.appliedDiscounts = [];
            this.discount = { type: "percent", value: 0 };
            this.notifyListeners();
            return this.discount;
        }

        if (type === "percent") {
            // RULE: Percent discount allows ONLY 1 active at a time (replaces previous % discount)
            this.appliedDiscounts = this.appliedDiscounts.filter(d => d && d.type !== "percent");
            this.appliedDiscounts.unshift({
                uid: "ad_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5),
                id: presetId,
                name: label,
                type: "percent",
                value: val
            });
        } else {
            // RULE: Fixed Baht discount can stack UNLIMITED times with any other % or ฿ discounts!
            this.appliedDiscounts.push({
                uid: "ad_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5),
                id: presetId,
                name: label,
                type: "fixed",
                value: val
            });
        }
        this.discount = { type, value: val };
        this.notifyListeners();
        return this.discount;
    }

    removeAppliedDiscount(uid) {
        if (!Array.isArray(this.appliedDiscounts)) return;
        this.appliedDiscounts = this.appliedDiscounts.filter(d => d && d.uid !== uid);
        if (this.appliedDiscounts.length === 0) {
            this.discount = { type: "percent", value: 0 };
        }
        this.notifyListeners();
    }

    clearAllDiscounts() {
        this.appliedDiscounts = [];
        this.discount = { type: "percent", value: 0 };
        this.notifyListeners();
    }

    toggleRedeemOnCartItem(cartItemId) {
        if (!this.cartMember) return false;
        const reqPoints = Number(this.loyaltySettings.redeemPoints || 10);
        if (Number(this.cartMember.points || 0) < reqPoints) return false;
        if (this.isRedeemingPoints && this.redeemedCartItemId === cartItemId) {
            this.isRedeemingPoints = false;
        this.redeemedCartItemId = null;
            this.redeemedCartItemId = null;
        } else {
            this.isRedeemingPoints = true;
            this.redeemedCartItemId = cartItemId;
        }
        this.notifyListeners();
        return this.isRedeemingPoints;
    }

    saveMember(member) {
        if (!this.members) this.members = [];
        if (!member.id) {
            member.id = "mem_" + Date.now();
            member.createdAt = new Date().toISOString();
            member.visitCount = 0;
            member.points = Number(member.points || 0);
        }
        const idx = this.members.findIndex(m => m.id === member.id);
        if (idx >= 0) {
            this.members[idx] = { ...this.members[idx], ...member };
        } else {
            this.members.unshift(member);
        }
        this.save();
        this.triggerMasterSync('members');
        return member;
    }

    deleteMember(memberId) {
        if (!this.members) return false;
        this.members = this.members.filter(m => m.id !== memberId);
        if (this.cartMember && this.cartMember.id === memberId) {
            this.clearCartMember();
        }
        this.save();
        this.triggerMasterSync('members');
        return true;
    }

    setCartMember(member) {
        this.cartMember = member;
        this.isRedeemingPoints = false;
        this.redeemedCartItemId = null;
        this.save();
    }

    clearCartMember() {
        this.cartMember = null;
        this.isRedeemingPoints = false;
        this.redeemedCartItemId = null;
        this.save();
    }

    toggleRedeemPoints(forceState = undefined) {
        if (!this.cartMember) return false;
        const requiredPts = Number(this.loyaltySettings.redeemPoints || 10);
        if ((this.cartMember.points || 0) < requiredPts) {
            this.isRedeemingPoints = false;
        this.redeemedCartItemId = null;
            this.save();
            return false;
        }
        this.isRedeemingPoints = typeof forceState === "boolean" ? forceState : !this.isRedeemingPoints;
        this.save();
        return this.isRedeemingPoints;
    }

    saveLoyaltySettings(settings) {
        this.loyaltySettings = { ...this.loyaltySettings, ...settings };
        this.save();
    }

    attachMemberToCompletedOrder(orderId, memberOrId) {
        const order = this.orders.find(o => o.id === orderId);
        if (!order || order.member) return false;
        const member = (typeof memberOrId === "string")
            ? (this.members || []).find(x => x.id === memberOrId)
            : memberOrId;
        if (!member) return false;

        const prevPts = Number(member.points || 0);
        let pts = 0;
        if (this.loyaltySettings.calcMode === "item") {
            pts = Math.floor((order.totals.totalItemCount || order.totals.itemCount || 1) / Number(this.loyaltySettings.itemsPerPoint || 1));
        } else {
            pts = Math.floor((order.totals.grandTotal || 0) / Number(this.loyaltySettings.amountPerPoint || 50));
        }
        order.pointsEarned = pts;

        const m = this.members.find(x => x.id === member.id);
        const newPts = prevPts + pts;
        if (m) {
            m.points = newPts;
            m.lastVisit = new Date().toISOString();
            m.visitCount = (m.visitCount || 0) + 1;
        }
        order.member = {
            ...member,
            previousPoints: prevPts,
            pointsEarned: pts,
            pointsRedeemed: 0,
            currentPoints: newPts,
            points: newPts
        };
        this.save();
        return true;
    }

    // ----------------------------------------------------------------------
    // SHOP BANK ACCOUNTS
    // ----------------------------------------------------------------------
    getShopBankAccounts() {
        if (!this.shopBankAccounts || this.shopBankAccounts.length === 0) {
            this.shopBankAccounts = this.getDefaultShopBankAccounts();
            this.save();
        }
        return this.shopBankAccounts;
    }

    getDefaultIncomeAccount() {
        const accounts = this.getShopBankAccounts();
        return accounts.find(a => a.isDefaultIncome) || accounts[0] || null;
    }

    getDefaultDestinationAccount() {
        const accounts = this.getShopBankAccounts();
        return accounts.find(a => a.isDefaultDestination) || accounts[1] || accounts[0] || null;
    }

    saveShopBankAccount(account) {
        if (!this.shopBankAccounts) this.shopBankAccounts = [];
        if (!account.id) {
            account.id = "bank_" + Date.now();
        }
        if (account.isDefaultIncome) {
            this.shopBankAccounts.forEach(a => { if (a.id !== account.id) a.isDefaultIncome = false; });
        }
        if (account.isDefaultDestination) {
            this.shopBankAccounts.forEach(a => { if (a.id !== account.id) a.isDefaultDestination = false; });
        }
        const idx = this.shopBankAccounts.findIndex(a => a.id === account.id);
        if (idx >= 0) {
            this.shopBankAccounts[idx] = { ...this.shopBankAccounts[idx], ...account };
        } else {
            this.shopBankAccounts.push(account);
        }
        this.save();
        this.triggerMasterSync('staff');
        return account;
    }

    deleteShopBankAccount(id) {
        if (!this.shopBankAccounts) return false;
        this.shopBankAccounts = this.shopBankAccounts.filter(a => a.id !== id);
        this.save();
        this.triggerMasterSync('staff');
        return true;
    }

    // ----------------------------------------------------------------------
    // USER & CASHIER LOGIN MANAGEMENT
    // ----------------------------------------------------------------------
    getUsers() {
        if (!this.users || this.users.length === 0) {
            this.users = this.getDefaultUsers();
            this.save();
        }
        return this.users;
    }

    getCurrentUser() {
        if (!this.currentUser) {
            const users = this.getUsers();
            this.currentUser = users[0] || this.getDefaultUsers()[0];
        }
        return this.currentUser;
    }

    setCurrentUser(userOrId) {
        let targetUser = null;
        if (typeof userOrId === "string") {
            targetUser = this.getUsers().find(u => u.id === userOrId || u.username === userOrId || u.email === userOrId);
        } else if (userOrId && typeof userOrId === "object") {
            targetUser = userOrId;
        }
        if (targetUser) {
            this.currentUser = targetUser;
            this.users.forEach(u => u.isCurrent = (u.id === targetUser.id));
            this.save();
            return this.currentUser;
        }
        return null;
    }

    saveUser(user) {
        if (!this.users) this.users = [];
        if (!user.id) {
            user.id = "user_" + Date.now();
        }
        if (user.userCode) {
            user.userCode = user.userCode.trim().toUpperCase().substring(0, 2);
        }
        const idx = this.users.findIndex(u => u.id === user.id);
        if (idx >= 0) {
            this.users[idx] = { ...this.users[idx], ...user };
        } else {
            this.users.push(user);
        }
        if (this.currentUser && this.currentUser.id === user.id) {
            this.currentUser = this.users[idx >= 0 ? idx : this.users.length - 1];
        }
        this.save();
        return user;
    }

    deleteUser(id) {
        if (!this.users || this.users.length <= 1) return false;
        this.users = this.users.filter(u => u.id !== id);
        if (this.currentUser && this.currentUser.id === id) {
            this.currentUser = this.users[0];
        }
        this.save();
        return true;
    }

    // ----------------------------------------------------------------------
    // EXPENSE INVOICES & VENDOR PROFILES ("ข้อมูลร้านค้า") & SETTLEMENT & ACCOUNTING
    // ----------------------------------------------------------------------
    normalizeVendorKey(nameStr) {
        if (!nameStr) return "";
        return String(nameStr)
            .toLowerCase()
            .replace(/บริษัท/g, "")
            .replace(/จำกัด\s*\(มหาชน\)/g, "")
            .replace(/\(มหาชน\)/g, "")
            .replace(/จำกัด/g, "")
            .replace(/หจก\.?/g, "")
            .replace(/ห้างหุ้นส่วนจำกัด/g, "")
            .replace(/บจก\.?/g, "")
            .replace(/บมจ\.?/g, "")
            .replace(/ร้านอาหาร/g, "")
            .replace(/ร้าน/g, "")
            .replace(/co\.,?\s*ltd\.?/gi, "")
            .replace(/public\s*company\s*limited/gi, "")
            .replace(/สาขาที่\s*\d+/g, "")
            .replace(/สาขา[^\s,()]*/g, "")
            .replace(/[\s\-_.,()\/\\'"]+/g, "")
            .trim();
    }

    extractVendorAliases(companyName, existingAliasesStr = "") {
        const aliasSet = new Set();
        if (existingAliasesStr) {
            String(existingAliasesStr).split(",").forEach(part => {
                const p = part.trim();
                if (p) aliasSet.add(p);
            });
        }
        const c = String(companyName || "").trim();
        if (c) {
            aliasSet.add(c);
            const cleanShort = c
                .replace(/บริษัท/g, "")
                .replace(/จำกัด\s*\(มหาชน\)/g, "")
                .replace(/\(มหาชน\)/g, "")
                .replace(/จำกัด/g, "")
                .replace(/หจก\.?/g, "")
                .replace(/ห้างหุ้นส่วนจำกัด/g, "")
                .trim();
            if (cleanShort) aliasSet.add(cleanShort);
            const cl = c.toLowerCase();
            if (cl.includes("ซีพี แอ็กซ์ตร้า") || cl.includes("cp axtra") || cl.includes("makro") || cl.includes("แม็คโคร")) {
                ["makro", "แม็คโคร", "ซีพี แอ็กซ์ตร้า", "CP AXTRA"].forEach(a => aliasSet.add(a));
            }
            if (cl.includes("ซีเจ") || cl.includes("cj more") || cl.includes("cj express")) {
                ["CJ MORE", "ซีเจ มอร์", "CJ Express"].forEach(a => aliasSet.add(a));
            }
            if (cl.includes("ซีพี ออลล์") || cl.includes("cp all") || cl.includes("7-eleven") || cl.includes("เซเว่น")) {
                ["7-Eleven", "เซเว่น", "ซีพี ออลล์", "CP ALL"].forEach(a => aliasSet.add(a));
            }
            if (cl.includes("บิ๊กซี") || cl.includes("big c")) {
                ["Big C", "บิ๊กซี"].forEach(a => aliasSet.add(a));
            }
            if (cl.includes("โลตัส") || cl.includes("lotus")) {
                ["Lotus's", "โลตัส"].forEach(a => aliasSet.add(a));
            }
            if (cl.includes("การประปาส่วนภูมิภาค") || cl.includes("กปภ") || cl.includes("ใบแจ้งค่าน้ำประปา")) {
                ["การประปาส่วนภูมิภาค", "กปภ.", "PWA", "ใบแจ้งค่าน้ำประปา"].forEach(a => aliasSet.add(a));
            }
            if (cl.includes("การไฟฟ้าส่วนภูมิภาค") || cl.includes("กฟภ") || cl.includes("ใบแจ้งค่าไฟฟ้า")) {
                ["การไฟฟ้าส่วนภูมิภาค", "กฟภ.", "PEA", "ใบแจ้งค่าไฟฟ้า"].forEach(a => aliasSet.add(a));
            }
        }
        return Array.from(aliasSet).join(", ");
    }

    isPosOwnerOrCustomerAddress(addrStr, companyNameStr = "") {
        const comp = String(companyNameStr || "").trim();
        if (comp.includes("การประปาส่วนภูมิภาค") || comp.includes("การไฟฟ้าส่วนภูมิภาค")) {
            return true;
        }
        const a = String(addrStr || "").trim();
        if (!a) return false;
        const lower = a.toLowerCase();
        const ownerPatterns = [
            "จิรายุส",
            "วิจักขณาลัญฉ์",
            "nimbus coffee",
            "นิมบัส",
            "44 ถ.หลักเมือง",
            "44 ถนนหลักเมือง",
            "44 ถ.ศรีพัฒนา",
            "44 ถนนศรีพัฒนา",
            "ผู้ใช้น้ำ",
            "ผู้ใช้ไฟ",
            "1329900435279"
        ];
        return ownerPatterns.some(pat => lower.includes(pat));
    }

    sanitizeVendorCompanyAndAddress(companyNameStr, addressStr) {
        let companyName = String(companyNameStr || "").trim();
        let address = String(addressStr || "").trim();
        if (address === "-") address = "";

        if (companyName.includes("การประปาส่วนภูมิภาค") || companyName.includes("ใบแจ้งค่าน้ำประปา")) {
            companyName = "การประปาส่วนภูมิภาค";
            address = "";
        } else if (companyName.includes("การไฟฟ้าส่วนภูมิภาค") || companyName.includes("ใบแจ้งค่าไฟฟ้า")) {
            companyName = "การไฟฟ้าส่วนภูมิภาค";
            address = "";
        }

        if (this.isPosOwnerOrCustomerAddress(address, companyName)) {
            address = "";
        }

        return { companyName, address };
    }

    getVendorProfiles() {
        if (!Array.isArray(this.vendorProfiles)) {
            this.vendorProfiles = [];
        }
        return this.vendorProfiles;
    }

    upsertVendorProfile(invOrVendor, skipSave = false, skipCountIncrement = false) {
        if (!invOrVendor) return null;
        if (!Array.isArray(this.vendorProfiles)) this.vendorProfiles = [];

        const sanitized = this.sanitizeVendorCompanyAndAddress(
            invOrVendor.companyName || invOrVendor.vendorName || "",
            invOrVendor.address || ""
        );
        const rawCompany = sanitized.companyName;
        if (!rawCompany || rawCompany === "-") return null;

        let rawTaxId = String(invOrVendor.taxId || "").replace(/[^0-9]/g, "").trim();
        if (rawTaxId.length < 10) rawTaxId = String(invOrVendor.taxId || "").trim();
        if (rawTaxId === "-" || rawTaxId === "1329900435279") rawTaxId = "";

        const normKey = this.normalizeVendorKey(rawCompany);
        if (!normKey && !rawTaxId) return null;

        let address = sanitized.address;
        let phone = String(invOrVendor.phone || "").trim();
        if (phone === "-") phone = "";
        const docType = String(invOrVendor.docType || invOrVendor.defaultDocType || "tax_invoice").trim();
        let itemsSummary = String(invOrVendor.itemsSummary || invOrVendor.defaultItemsSummary || "").trim();
        if (itemsSummary === "-") itemsSummary = "";
        const paymentMethod = String(invOrVendor.paymentMethod || invOrVendor.defaultPaymentMethod || "cash").trim();
        let bankAccountName = String(invOrVendor.bankAccountName || invOrVendor.defaultBankAccountName || "").trim();
        if (bankAccountName === "-") bankAccountName = "";
        const visualSignature = String(invOrVendor.visualSignature || "").trim();

        let matchIdx = -1;
        for (let i = 0; i < this.vendorProfiles.length; i++) {
            const v = this.vendorProfiles[i];
            if (!v) continue;
            const vTax = String(v.taxId || "").replace(/[^0-9]/g, "").trim();
            const vKey = this.normalizeVendorKey(v.companyName);
            const vAliases = String(v.aliases || "").toLowerCase();

            if (rawTaxId && rawTaxId.length >= 10 && vTax && vTax === rawTaxId) {
                matchIdx = i;
                break;
            }
            if (normKey && vKey && normKey === vKey) {
                matchIdx = i;
                break;
            }
            if (normKey && normKey.length >= 4 && vAliases) {
                const aliasParts = vAliases.split(",").map(s => this.normalizeVendorKey(s));
                if (aliasParts.includes(normKey)) {
                    matchIdx = i;
                    break;
                }
            }
        }

        const nowIso = new Date().toISOString();
        if (matchIdx >= 0) {
            const cur = this.vendorProfiles[matchIdx];
            const curSan = this.sanitizeVendorCompanyAndAddress(cur.companyName || "", cur.address || "");
            const isCanonicalUtility = (rawCompany === "การประปาส่วนภูมิภาค" || rawCompany === "การไฟฟ้าส่วนภูมิภาค");
            const bestCompany = isCanonicalUtility ? rawCompany : ((rawCompany.length >= String(curSan.companyName || "").length) ? rawCompany : curSan.companyName);
            const mergedAliases = this.extractVendorAliases(bestCompany, (cur.aliases || "") + (invOrVendor.aliases ? "," + invOrVendor.aliases : "") + "," + rawCompany);
            const bestTaxId = (rawTaxId && rawTaxId.length >= 10) ? rawTaxId : (cur.taxId || rawTaxId);
            const bestAddress = isCanonicalUtility ? "" : ((address && address.length >= String(curSan.address || "").length) ? address : (curSan.address || address));
            const bestPhone = phone || cur.phone || "";
            const bestDocType = docType || cur.defaultDocType || "tax_invoice";
            const bestItems = itemsSummary || cur.defaultItemsSummary || "";
            const bestPay = paymentMethod || cur.defaultPaymentMethod || "transfer";
            const bestBank = bankAccountName || cur.defaultBankAccountName || "";

            const sigList = Array.isArray(cur.visualSignatures) ? [...cur.visualSignatures] : [];
            if (visualSignature && !sigList.includes(visualSignature)) {
                sigList.unshift(visualSignature);
                if (sigList.length > 5) sigList.length = 5;
            }

            const newCount = skipCountIncrement
                ? Math.max(Number(cur.usageCount || 1), Number(invOrVendor.usageCount || 1))
                : (Number(cur.usageCount || 0) + 1);

            this.vendorProfiles[matchIdx] = {
                ...cur,
                companyName: bestCompany,
                aliases: mergedAliases,
                taxId: bestTaxId,
                address: bestAddress,
                phone: bestPhone,
                defaultDocType: bestDocType,
                defaultItemsSummary: bestItems,
                defaultPaymentMethod: bestPay,
                defaultBankAccountName: bestBank,
                visualSignatures: sigList,
                usageCount: newCount,
                updatedAt: invOrVendor.updatedAt || nowIso
            };
            if (!skipSave) this.save();
            return this.vendorProfiles[matchIdx];
        } else {
            const vendorId = invOrVendor.vendorId || ("VEN-" + String(this.vendorProfiles.length + 1).padStart(4, "0"));
            const aliases = this.extractVendorAliases(rawCompany, invOrVendor.aliases || "");
            const newVendor = {
                vendorId,
                companyName: rawCompany,
                aliases,
                taxId: rawTaxId,
                address,
                phone,
                defaultDocType: docType || "tax_invoice",
                defaultItemsSummary: itemsSummary,
                defaultPaymentMethod: paymentMethod || "cash",
                defaultBankAccountName: bankAccountName,
                visualSignatures: visualSignature ? [visualSignature] : (Array.isArray(invOrVendor.visualSignatures) ? invOrVendor.visualSignatures : []),
                usageCount: Number(invOrVendor.usageCount || 1),
                updatedAt: invOrVendor.updatedAt || nowIso
            };
            this.vendorProfiles.push(newVendor);
            if (!skipSave) this.save();
            return newVendor;
        }
    }

    rebuildVendorProfilesFromInvoices() {
        if (!Array.isArray(this.vendorProfiles)) this.vendorProfiles = [];
        const existingCopy = [...this.vendorProfiles];
        this.vendorProfiles = [];
        existingCopy.forEach(v => {
            this.upsertVendorProfile(v, true, true);
        });
        const invList = Array.isArray(this.expenseInvoices) ? [...this.expenseInvoices].reverse() : [];
        invList.forEach(inv => {
            if (inv && inv.companyName && String(inv.companyName).trim() !== "-") {
                this.upsertVendorProfile(inv, true, true);
            }
        });
        this.save();
        return this.vendorProfiles;
    }

    mergeRemoteVendors(remoteVendors = []) {
        if (!Array.isArray(remoteVendors) || remoteVendors.length === 0) return this.getVendorProfiles();
        remoteVendors.forEach(rv => {
            this.upsertVendorProfile(rv, true, true);
        });
        this.save();
        return this.vendorProfiles;
    }

    findMatchingVendor(queryOrObj, visualSignature = "") {
        const profiles = this.getVendorProfiles();
        if (!profiles || profiles.length === 0) return null;

        let qName = "";
        let qTax = "";
        let qPhone = "";
        let qRawText = "";

        if (typeof queryOrObj === "string") {
            qName = queryOrObj.trim();
            qTax = queryOrObj.replace(/[^0-9]/g, "").trim();
            qRawText = queryOrObj.toLowerCase();
        } else if (queryOrObj && typeof queryOrObj === "object") {
            qName = String(queryOrObj.companyName || queryOrObj.vendorName || "").trim();
            qTax = String(queryOrObj.taxId || "").replace(/[^0-9]/g, "").trim();
            qPhone = String(queryOrObj.phone || "").replace(/[^0-9]/g, "").trim();
            qRawText = (qName + " " + (queryOrObj.address || "") + " " + (queryOrObj.itemsSummary || "") + " " + (queryOrObj.notes || "")).toLowerCase();
        }

        // 1. Exact Tax ID match (10-13 digits)
        if (qTax && qTax.length >= 10) {
            const byTax = profiles.find(v => {
                const vt = String(v.taxId || "").replace(/[^0-9]/g, "").trim();
                return vt && vt === qTax;
            });
            if (byTax) return { vendor: byTax, matchType: "เลขผู้เสียภาษีตรงกัน 100%" };
        }

        // 2. Normalized Company Name / Alias match
        const qNorm = this.normalizeVendorKey(qName);
        if (qNorm && qNorm.length >= 2) {
            for (const v of profiles) {
                const vNorm = this.normalizeVendorKey(v.companyName);
                if (vNorm && (vNorm === qNorm || (qNorm.length >= 4 && (vNorm.includes(qNorm) || qNorm.includes(vNorm))))) {
                    return { vendor: v, matchType: "ชื่อร้านค้าตรงกับฐานข้อมูล" };
                }
                const aliasList = String(v.aliases || "").split(",").map(a => this.normalizeVendorKey(a)).filter(Boolean);
                for (const al of aliasList) {
                    if (al === qNorm || (qNorm.length >= 3 && al.length >= 3 && (al.includes(qNorm) || qNorm.includes(al)))) {
                        return { vendor: v, matchType: "ชื่อย่อ/โลโก้ใบเสร็จตรงกัน" };
                    }
                }
            }
        }

        // 3. Raw text keyword / alias detection
        if (qRawText && qRawText.length >= 3) {
            for (const v of profiles) {
                const aliasRaw = String(v.aliases || "").split(",").map(a => a.trim().toLowerCase()).filter(a => a.length >= 3);
                for (const al of aliasRaw) {
                    if (qRawText.includes(al)) {
                        return { vendor: v, matchType: "ตรวจพบคีย์เวิร์ด " + al + " ในใบเสร็จ" };
                    }
                }
            }
        }

        // 4. Phone number match
        if (qPhone && qPhone.length >= 9) {
            const byPhone = profiles.find(v => {
                const vp = String(v.phone || "").replace(/[^0-9]/g, "").trim();
                return vp && vp.length >= 9 && (vp === qPhone || vp.includes(qPhone) || qPhone.includes(vp));
            });
            if (byPhone) return { vendor: byPhone, matchType: "เบอร์โทรศัพท์ร้านค้าตรงกัน" };
        }

        // 5. Visual Layout Signature match
        if (visualSignature) {
            let bestVendor = null;
            let bestSim = 0;
            for (const v of profiles) {
                const sigs = Array.isArray(v.visualSignatures) ? v.visualSignatures : [];
                for (const sig of sigs) {
                    const sim = this.compareVisualSignatures(visualSignature, sig);
                    if (sim > bestSim) {
                        bestSim = sim;
                        bestVendor = v;
                    }
                }
            }
            if (bestVendor && bestSim >= 0.90) {
                return { vendor: bestVendor, matchType: "โครงสร้างใบเสร็จคล้ายกัน (" + Math.round(bestSim * 100) + "%)" };
            }
        }

        return null;
    }

    compareVisualSignatures(sigA, sigB) {
        if (!sigA || !sigB) return 0;
        const partsA = String(sigA).split("|").map(Number);
        const partsB = String(sigB).split("|").map(Number);
        if (partsA.length !== partsB.length || partsA.length < 4) return 0;
        const ratioDiff = Math.abs(partsA[0] - partsB[0]);
        if (ratioDiff > 35) return 0;
        let sumDiff = 0;
        for (let i = 0; i < partsA.length; i++) {
            sumDiff += Math.abs(partsA[i] - partsB[i]);
        }
        const avgDiff = sumDiff / partsA.length;
        return Math.max(0, 1 - (avgDiff / 100));
    }

    // ----------------------------------------------------------------------
    // HOLDING QUEUE (à¸£à¸°à¸šà¸šà¸žà¸±à¸à¸‚à¹‰à¸­à¸¡à¸¹à¸¥à¹ƒà¸šà¹€à¸ªà¸£à¹‡à¸ˆ & à¸„à¸´à¸§à¸ªà¹à¸à¸™à¸«à¸¥à¸²à¸¢à¸£à¸¹à¸›)
    // ----------------------------------------------------------------------
    getHoldingInvoices() {
        if (!Array.isArray(this.holdingInvoices)) this.holdingInvoices = [];
        // Auto-clean any items that have already been confirmed & saved into expenseInvoices or marked synced
        const savedIds = new Set((this.expenseInvoices || []).map(e => e && String(e.id)));
        const beforeLen = this.holdingInvoices.length;
        this.holdingInvoices = this.holdingInvoices.filter(h => {
            if (!h || !h.id) return false;
            if (h.holdingStatus === "synced" || h.googleSynced === true) return false;
            if (h.isVerified === true && savedIds.has(String(h.id))) return false;
            return true;
        });
        if (this.holdingInvoices.length !== beforeLen) {
            this.save();
        }
        return this.holdingInvoices;
    }

    getHoldingInvoice(id) {
        if (!Array.isArray(this.holdingInvoices)) this.holdingInvoices = [];
        return this.holdingInvoices.find(item => item && String(item.id) === String(id)) || null;
    }

    saveHoldingInvoice(item, skipSave = false) {
        if (!Array.isArray(this.holdingInvoices)) this.holdingInvoices = [];
        if (!item.id) {
            item.id = "inv_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7);
        }
        if (!item.recordedAt) {
            item.recordedAt = new Date().toISOString();
        }
        if (item.imageData) {
            this.saveImageToVault(item.id, item.imageData, item.originalImageData);
            item.hasImage = true;
        }
        const idx = this.holdingInvoices.findIndex(h => h && String(h.id) === String(item.id));
        if (idx >= 0) {
            this.holdingInvoices[idx] = {
                ...this.holdingInvoices[idx],
                ...item,
                updatedAt: new Date().toISOString()
            };
        } else {
            this.holdingInvoices.unshift({
                ...item,
                updatedAt: new Date().toISOString()
            });
        }
        if (item.isVerified && item.companyName && String(item.companyName).trim() !== "-") {
            this.upsertVendorProfile(item, true, true);
        }
        if (!skipSave) this.save();
        return item;
    }

    deleteHoldingInvoice(id, keepImageInVault = false) {
        if (!Array.isArray(this.holdingInvoices)) return false;
        const initLen = this.holdingInvoices.length;
        this.holdingInvoices = this.holdingInvoices.filter(h => h && String(h.id) !== String(id));
        if (!keepImageInVault) {
            const existsInHistory = (this.expenseInvoices || []).some(e => e && String(e.id) === String(id));
            if (!existsInHistory) {
                this.deleteImageFromVault(id);
            }
        }
        if (this.holdingInvoices.length !== initLen) {
            this.save();
            return true;
        }
        return false;
    }

    clearSyncedHoldingInvoices() {
        if (!Array.isArray(this.holdingInvoices)) return 0;
        const before = this.holdingInvoices.length;
        const savedIds = new Set((this.expenseInvoices || []).map(e => e && String(e.id)));
        this.holdingInvoices = this.holdingInvoices.filter(h => !(h && (h.holdingStatus === "synced" || h.googleSynced || h.isVerified || savedIds.has(String(h.id)))));
        const removed = before - this.holdingInvoices.length;
        if (removed > 0) this.save();
        return removed;
    }

    mergeRemoteHoldingInvoices(remoteHolding = []) {
        if (!Array.isArray(remoteHolding) || remoteHolding.length === 0) return this.getHoldingInvoices();
        if (!Array.isArray(this.holdingInvoices)) this.holdingInvoices = [];
        // Self-heal: remove any empty unverified ghost records in expenseInvoices that were accidentally saved before scanning
        if (Array.isArray(this.expenseInvoices)) {
            const beforeExpLen = this.expenseInvoices.length;
            this.expenseInvoices = this.expenseInvoices.filter(e => {
                if (!e) return false;
                if (!e.googleSynced && !e.isVerified && !String(e.companyName || "").trim() && Number(e.totalAmount || 0) <= 0) {
                    return false;
                }
                return true;
            });
            if (this.expenseInvoices.length !== beforeExpLen) this.save();
        }
        const savedIds = new Set((this.expenseInvoices || [])
            .filter(e => e && (e.googleSynced === true || (e.isVerified === true && Number(e.totalAmount || 0) > 0)))
            .map(e => String(e.id)));
        let changed = false;
        remoteHolding.forEach(rh => {
            if (!rh || !rh.id) return;
            // Do NOT re-import items into Holding if they were already confirmed & saved or marked synced
            if (rh.holdingStatus === "synced" || rh.googleSynced === true || savedIds.has(String(rh.id))) {
                return;
            }
            const localIdx = this.holdingInvoices.findIndex(lh => lh && String(lh.id) === String(rh.id));
            if (localIdx === -1) {
                this.holdingInvoices.unshift({
                    ...rh,
                    holdingStatus: rh.holdingStatus || "pending_scan"
                });
                changed = true;
            } else {
                const localItem = this.holdingInvoices[localIdx];
                if (!localItem.isModifiedAfterSync) {
                    this.holdingInvoices[localIdx] = {
                        ...rh,
                        ...localItem,
                        fileUrl: localItem.fileUrl || rh.fileUrl || rh.imageFileUrl || "",
                        imageFileUrl: localItem.imageFileUrl || rh.imageFileUrl || rh.fileUrl || "",
                        pdfUrl: localItem.pdfUrl || rh.pdfUrl || ""
                    };
                    changed = true;
                }
            }
        });
        // Sort newest uploaded/recorded mobile items first so users immediately see fresh uploads at the top
        if (changed) {
            this.holdingInvoices.sort((a, b) => {
                const ta = new Date(a?.recordedAt || a?.updatedAt || 0).getTime() || 0;
                const tb = new Date(b?.recordedAt || b?.updatedAt || 0).getTime() || 0;
                return tb - ta;
            });
            this.save();
        }
        return this.getHoldingInvoices();
    }

    saveExpenseInvoice(invoice) {
        if (!this.expenseInvoices) this.expenseInvoices = [];
        if (!invoice.id) {
            invoice.id = "inv_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7);
        }
        if (!invoice.recordedAt) {
            invoice.recordedAt = new Date().toISOString();
        }
        if (invoice.imageData) {
            this.saveImageToVault(invoice.id, invoice.imageData, invoice.originalImageData);
            invoice.hasImage = true;
        }
        const existingIdx = this.expenseInvoices.findIndex(item => item.id === invoice.id);
        if (existingIdx >= 0) {
            this.expenseInvoices[existingIdx] = { ...this.expenseInvoices[existingIdx], ...invoice, updatedAt: new Date().toISOString() };
        } else {
            this.expenseInvoices.unshift(invoice);
        }
        // Once confirmed and saved into expenseInvoices, remove it from Holding Queue immediately!
        if (Array.isArray(this.holdingInvoices)) {
            this.holdingInvoices = this.holdingInvoices.filter(h => h && String(h.id) !== String(invoice.id));
        }
        if (window.invoiceScanner && typeof window.invoiceScanner._clearDeletedTombstone === "function") {
            window.invoiceScanner._clearDeletedTombstone(invoice);
        }
        this.upsertVendorProfile(invoice, true, existingIdx >= 0);

        // Also keep local accountingEntries ("รายการบัญชี") synchronized with saved invoice
        try {
            if (!Array.isArray(this.accountingEntries)) this.accountingEntries = [];
            const isCash = invoice.paymentMethod === "cash" || invoice.paymentMethod === "เงินสด";
            const totalAmt = Number(invoice.totalAmount || 0);
            const accEntry = {
                id: invoice.id,
                uniqueId: invoice.id,
                date: invoice.docDate || new Date().toISOString().split("T")[0],
                docNumber: invoice.docNumber || "",
                title: invoice.companyName || "ค่าใช้จ่าย",
                category: "expense",
                categoryTh: "รายจ่าย",
                type: isCash ? "cash" : "transfer",
                typeTh: isCash ? "เงินสด" : "เงินโอน",
                accountName: !isCash ? (invoice.bankAccountName || "MAKE by Kbank") : "",
                cashAmount: isCash ? totalAmt : 0,
                transferAmount: !isCash ? totalAmt : 0,
                creditAmount: 0,
                totalAmount: totalAmt,
                notes: ((invoice.itemsSummary ? invoice.itemsSummary + " " : "") + (invoice.notes || "")).trim(),
                username: invoice.username || "-",
                hasImage: !!invoice.hasImage,
                fileUrl: invoice.fileUrl || invoice.imageFileUrl || "",
                googleSynced: !!invoice.googleSynced,
                recordedAt: invoice.recordedAt || new Date().toISOString()
            };
            const accIdx = this.accountingEntries.findIndex(a => a && (String(a.id) === String(invoice.id) || String(a.uniqueId) === String(invoice.id)));
            if (accIdx >= 0) {
                this.accountingEntries[accIdx] = { ...this.accountingEntries[accIdx], ...accEntry, updatedAt: new Date().toISOString() };
            } else {
                this.accountingEntries.unshift(accEntry);
            }
        } catch (accSyncErr) {}

        this.save();
        return invoice;
    }

        _isDocMatch(a, b) {
        const da = this._normalizeDocForCorrelation(a);
        const db = this._normalizeDocForCorrelation(b);
        if (!da || !db) return false;
        if (da === db) return true;
        const za = da.replace(/^0+/, "");
        const zb = db.replace(/^0+/, "");
        if (za && zb && za === zb) return true;
        return false;
    }

    _normalizeDocForCorrelation(val) {
        const s = String(val || "").replace(/^'+/, "").trim();
        if (!s || s === "-" || s === "—" || s.toLowerCase() === "null" || s.toLowerCase() === "undefined") return "";
        return s.replace(/[\s\-_\/\\]/g, "").toLowerCase();
    }

    _normalizeNameForCorrelation(val) {
        const s = String(val || "").trim().toLowerCase();
        if (!s || s === "-" || s === "—") return "";
        return s
            .replace(/บริษัท|จำกัด|\(มหาชน\)|มหาชน|ห้างหุ้นส่วนจำกัด|หจก\.|บจก\.|บมจ\.|ร้าน|สาขา|สำนักงานใหญ่/g, "")
            .replace(/[\s\.\,\-\(\)\[\]\"\'\/\\]/g, "")
            .trim();
    }

    _isSameOrContainedName(a, b) {
        const na = this._normalizeNameForCorrelation(a);
        const nb = this._normalizeNameForCorrelation(b);
        if (!na || !nb) return false;
        if (na === nb) return true;
        if (na.length >= 3 && nb.length >= 3 && (na.includes(nb) || nb.includes(na))) return true;
        return false;
    }

    _normalizeDateForCorrelation(val) {
        const str = String(val || "").trim();
        if (!str) return "";
        const isoM = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
        if (isoM) {
            let y = parseInt(isoM[1], 10);
            if (y > 2400) y -= 543;
            return `${y}-${String(isoM[2]).padStart(2, "0")}-${String(isoM[3]).padStart(2, "0")}`;
        }
        const dmyM = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
        if (dmyM) {
            let y = parseInt(dmyM[3], 10);
            if (y > 2400) y -= 543;
            return `${y}-${String(dmyM[2]).padStart(2, "0")}-${String(dmyM[1]).padStart(2, "0")}`;
        }
        return str;
    }

    deleteExpenseInvoice(id, invoiceCriteria = null) {
        if (!this.expenseInvoices) this.expenseInvoices = [];
        const target = invoiceCriteria || this.expenseInvoices.find(item => item && String(item.id) === String(id)) || { id };
        const targetId = String(target.id || id || "").trim();
        const isSyntheticRowId = /^(?:INV_)?ROW_\d+$/i.test(targetId);
        const targetDoc = this._normalizeDocForCorrelation(target.docNumber);
        const targetName = String(target.companyName || target.title || "").trim();
        const targetAmt = Number(target.totalAmount !== undefined ? target.totalAmount : (target.amount || 0));
        const targetDate = this._normalizeDateForCorrelation(target.docDate || target.date);

        const deletedIds = new Set();
        if (targetId) deletedIds.add(targetId);

        // 1. Remove from expenseInvoices ("ใบเสร็จและใบกำกับภาษี")
        // If an exact ID match exists, delete ONLY that specific record so if the user is resolving a duplicate pair,
        // the other copy stays intact and immediately loses its duplicate warning!
        const initialInvLen = this.expenseInvoices.length;
        const hasExactIdMatch = Boolean(targetId && !isSyntheticRowId && this.expenseInvoices.some(item => item && String(item.id) === targetId));
        this.expenseInvoices = this.expenseInvoices.filter(item => {
            if (!item) return false;
            if (targetId && String(item.id) === targetId) {
                deletedIds.add(String(item.id));
                return false;
            }
            if (hasExactIdMatch) return true;
            const iDoc = this._normalizeDocForCorrelation(item.docNumber);
            const iName = String(item.companyName || "").trim();
            const iAmt = Number(item.totalAmount || 0);
            const iDate = this._normalizeDateForCorrelation(item.docDate);

            // Fallback match (only when no exact ID match): เลขที่เอกสาร + (ชื่อบริษัท/ร้านค้า หรือ ยอดเงินรวม)
            if (targetDoc && iDoc && this._isDocMatch(targetDoc, iDoc)) {
                if (this._isSameOrContainedName(targetName, iName) || (targetAmt > 0 && Math.abs(targetAmt - iAmt) < 0.015)) {
                    if (item.id) deletedIds.add(String(item.id));
                    return false;
                }
            }
            // Match when no docNumber: ชื่อบริษัท/ร้านค้า + ยอดเงินรวม + วันที่
            if (!targetDoc && !iDoc && this._isSameOrContainedName(targetName, iName) && targetAmt > 0 && Math.abs(targetAmt - iAmt) < 0.015) {
                if (!targetDate || !iDate || targetDate === iDate) {
                    if (item.id) deletedIds.add(String(item.id));
                    return false;
                }
            }
            return true;
        });

        // 2. Remove from holdingInvoices ("คิวพักใบเสร็จ (Holding)") ONLY by exact ID (never wipe another duplicate copy in Holding!)
        if (Array.isArray(this.holdingInvoices)) {
            this.holdingInvoices = this.holdingInvoices.filter(h => {
                if (!h) return false;
                if (deletedIds.has(String(h.id))) return false;
                return true;
            });
        }

        // 3. Remove linked record(s) from accountingEntries ("รายการบัญชี")
        // Matching:
        // - UniqueID == ID
        // - รายการบัญชี.[เลขที่ใบเสร็จ] == ใบเสร็จและใบกำกับภาษี.[เลขที่เอกสาร] + รายการบัญชี.[ชื่อรายการ] == ใบเสร็จและใบกำกับภาษี.[ชื่อบริษัท/ร้านค้า]
        // - รายการบัญชี.[เลขที่ใบเสร็จ] == ใบเสร็จและใบกำกับภาษี.[เลขที่เอกสาร] + ยอดเงินเท่ากัน
        // - รายการบัญชี.[ชื่อรายการ] == ใบเสร็จและใบกำกับภาษี.[ชื่อบริษัท/ร้านค้า] + ยอดเงินเท่ากัน + วันที่เดียวกัน
        if (Array.isArray(this.accountingEntries)) {
            this.accountingEntries = this.accountingEntries.filter(acc => {
                if (!acc) return false;
                const aId = String(acc.uniqueId || acc.id || "").trim();
                if (!isSyntheticRowId && aId && deletedIds.has(aId)) return false;

                const aDoc = this._normalizeDocForCorrelation(acc.docNumber);
                const aTitle = String(acc.title || acc.companyName || "").trim();
                const aTotal = Number(acc.totalAmount !== undefined ? acc.totalAmount : (Number(acc.cashAmount || 0) + Number(acc.transferAmount || 0) + Number(acc.creditAmount || 0)));
                const aDate = this._normalizeDateForCorrelation(acc.date || acc.docDate);

                if (targetDoc && aDoc && this._isDocMatch(targetDoc, aDoc)) {
                    if (this._isSameOrContainedName(targetName, aTitle) || (targetAmt > 0 && Math.abs(targetAmt - aTotal) < 0.015)) {
                        return false;
                    }
                }
                if (this._isSameOrContainedName(targetName, aTitle) && targetAmt > 0 && Math.abs(targetAmt - aTotal) < 0.015) {
                    const dateOk = !targetDate || !aDate || targetDate === aDate;
                    const docOk = !targetDoc || !aDoc || targetDoc === aDoc;
                    if (dateOk && docOk) {
                        return false;
                    }
                }
                return true;
            });
        }

        // 4. Clean up image from IndexedDB Vault
        if (window.imageVault) {
            deletedIds.forEach(dId => {
                window.imageVault.deleteImage(dId).catch(() => {});
            });
        }

        this.save();
        return this.expenseInvoices.length !== initialInvLen || deletedIds.size > 0;
    }

    getExpenseInvoice(id) {
        return (this.expenseInvoices || []).find(item => item.id === id);
    }

    saveDailySettlement(settlementData) {
        if (!this.dailySettlements) this.dailySettlements = [];
        this.dailySettlements.unshift(settlementData);
        this.save();
    }

    // ----------------------------------------------------------------------
    // ACCOUNTING ENTRIES (รายการบัญชี)
    // ----------------------------------------------------------------------
    getAccountingEntries() {
        if (!this.accountingEntries) this.accountingEntries = [];
        return this.accountingEntries;
    }

    getAccountingEntry(id) {
        return (this.getAccountingEntries() || []).find(item => item.id === id || item.uniqueId === id);
    }

    saveAccountingEntry(entry) {
        if (!this.accountingEntries) this.accountingEntries = [];
        if (!entry.id) {
            entry.id = entry.uniqueId || ("acc_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7));
        }
        if (!entry.uniqueId) {
            entry.uniqueId = entry.id;
        }
        if (!entry.recordedAt) {
            entry.recordedAt = new Date().toISOString();
        }
        const existingIdx = this.accountingEntries.findIndex(item => item.id === entry.id || item.uniqueId === entry.uniqueId);
        if (existingIdx >= 0) {
            this.accountingEntries[existingIdx] = { ...this.accountingEntries[existingIdx], ...entry, updatedAt: new Date().toISOString() };
        } else {
            this.accountingEntries.unshift(entry);
        }
        this.save();
        return entry;
    }

    deleteAccountingEntry(id) {
        if (!this.accountingEntries) return false;
        const targetAcc = this.accountingEntries.find(item => item && (item.id === id || item.uniqueId === id));
        const initialLen = this.accountingEntries.length;
        this.accountingEntries = this.accountingEntries.filter(item => item.id !== id && item.uniqueId !== id);

        // Also cascade-delete any linked expense invoice in "ใบเสร็จและใบกำกับภาษี"
        if (targetAcc && Array.isArray(this.expenseInvoices)) {
            const aDoc = this._normalizeDocForCorrelation(targetAcc.docNumber);
            const aTitle = String(targetAcc.title || "").trim();
            const aTotal = Number(targetAcc.totalAmount !== undefined ? targetAcc.totalAmount : (Number(targetAcc.cashAmount || 0) + Number(targetAcc.transferAmount || 0) + Number(targetAcc.creditAmount || 0)));
            const aDate = this._normalizeDateForCorrelation(targetAcc.date);

            this.expenseInvoices = this.expenseInvoices.filter(inv => {
                if (!inv) return false;
                if (String(inv.id) === String(id) || (targetAcc.uniqueId && String(inv.id) === String(targetAcc.uniqueId))) return false;
                const iDoc = this._normalizeDocForCorrelation(inv.docNumber);
                const iName = String(inv.companyName || "").trim();
                const iAmt = Number(inv.totalAmount || 0);
                const iDate = this._normalizeDateForCorrelation(inv.docDate);

                if (aDoc && iDoc && this._isDocMatch(aDoc, iDoc) && (this._isSameOrContainedName(aTitle, iName) || (aTotal > 0 && Math.abs(aTotal - iAmt) < 0.015))) {
                    return false;
                }
                if (this._isSameOrContainedName(aTitle, iName) && aTotal > 0 && Math.abs(aTotal - iAmt) < 0.015 && (!aDate || !iDate || aDate === iDate)) {
                    return false;
                }
                return true;
            });
        }

        if (this.accountingEntries.length !== initialLen) {
            this.save();
            return true;
        }
        return false;
    }

    setAccountingEntries(entries) {
        this.accountingEntries = Array.isArray(entries) ? entries : [];
        this.save();
    }

    // ----------------------------------------------------------------------
    // STAFF & ROSTER & PAYROLL
    // ----------------------------------------------------------------------
    getStaffList() {
        if (!this.staffList || this.staffList.length === 0) {
            this.staffList = this.getDefaultStaff();
            this.save();
        }
        return this.staffList;
    }

    getStaff(id) {
        return this.getStaffList().find(s => String(s.id) === String(id));
    }

    saveStaff(staff) {
        if (!this.staffList) this.staffList = [];
        if (!staff.id) {
            staff.id = "staff_" + Date.now();
        }
        const idx = this.staffList.findIndex(s => String(s.id) === String(staff.id));
        if (idx >= 0) {
            this.staffList[idx] = { ...this.staffList[idx], ...staff };
        } else {
            this.staffList.push(staff);
        }
        this.save();
        this.triggerMasterSync('staff');
        return staff;
    }

    submitStaffResignation(id, dateStr) {
        const staff = this.getStaff(id);
        if (staff) {
            staff.status = "resigned";
            staff.resignationDate = dateStr || new Date().toISOString().split("T")[0];
            this.save();
            this.triggerMasterSync('staff');
            return true;
        }
        return false;
    }

    cancelStaffResignation(id) {
        const staff = this.getStaff(id);
        if (staff) {
            staff.status = "active";
            staff.resignationDate = null;
            this.save();
            this.triggerMasterSync('staff');
            return true;
        }
        return false;
    }

    deleteStaff(id) {
        if (!this.staffList) return false;
        const initialLen = this.staffList.length;
        this.staffList = this.staffList.filter(s => s.id !== id);
        if (this.staffList.length !== initialLen) {
            this.save();
            this.triggerMasterSync('staff');
            return true;
        }
        return false;
    }

    getHolidays(year = 2026) {
        if (!this.holidays) this.holidays = {};
        const y = String(year || 2026);
        this.sanitizeCorruptedData();
        const hasYearHolidays = Object.keys(this.holidays).some(k => k.startsWith(`${y}-`));
        if (!hasYearHolidays) {
            const defs = this.getDefaultHolidays(year);
            Object.keys(defs || {}).forEach(k => {
                if (!this.holidays[k]) {
                    this.holidays[k] = defs[k];
                }
            });
            this.save();
        }
        return this.holidays;
    }

    saveHoliday(dateStr, title) {
        if (!this.holidays) this.holidays = {};
        if (title) {
            this.holidays[dateStr] = title;
        } else {
            delete this.holidays[dateStr];
        }
        this.save();
    }

    deleteHoliday(dateStr) {
        if (this.holidays && this.holidays[dateStr]) {
            delete this.holidays[dateStr];
            this.save();
            return true;
        }
        return false;
    }

    getRoster(monthKey) {
        if (!this.rosterSchedules) this.rosterSchedules = {};
        if (!this.rosterSchedules[monthKey]) {
            this.rosterSchedules[monthKey] = { cells: {}, cellColors: {}, otMeta: {}, otRequests: {} };
        }
        return this.rosterSchedules[monthKey];
    }

    saveRosterMonth(monthKey, scheduleData) {
        if (!this.rosterSchedules) this.rosterSchedules = {};
        this.rosterSchedules[monthKey] = scheduleData;
        this.save();
    }

    setRosterCell(monthKey, staffId, day, shiftCode) {
        if (!this.rosterSchedules) this.rosterSchedules = {};
        if (!this.rosterSchedules[monthKey]) {
            this.rosterSchedules[monthKey] = { cells: {}, otRequests: {} };
        }
        if (!this.rosterSchedules[monthKey].cells) {
            this.rosterSchedules[monthKey].cells = {};
        }
        if (!this.rosterSchedules[monthKey].cells[staffId]) {
            this.rosterSchedules[monthKey].cells[staffId] = {};
        }
        this.rosterSchedules[monthKey].cells[staffId][day] = shiftCode;
        this.save();
    }

    getPayrollPayments(monthKey, period) {
        if (!this.payrollPayments) this.payrollPayments = {};
        if (!this.payrollPayments[monthKey]) return {};
        if (period) return this.payrollPayments[monthKey][period] || {};
        return this.payrollPayments[monthKey];
    }

    savePayrollPayment(monthKey, period, staffId, paymentData) {
        if (!this.payrollPayments) this.payrollPayments = {};
        if (!this.payrollPayments[monthKey]) this.payrollPayments[monthKey] = {};
        if (!this.payrollPayments[monthKey][period]) this.payrollPayments[monthKey][period] = {};
        this.payrollPayments[monthKey][period][staffId] = {
            ...this.payrollPayments[monthKey][period][staffId],
            ...paymentData,
            paidAt: paymentData.paidAt || new Date().toISOString()
        };
        this.save();
    }

    deletePayrollPayment(monthKey, period, staffId) {
        if (this.payrollPayments && this.payrollPayments[monthKey] && this.payrollPayments[monthKey][period]) {
            delete this.payrollPayments[monthKey][period][staffId];
            this.save();
            return true;
        }
        return false;
    }

    // ----------------------------------------------------------------------
    // ROSTER SYMBOLS & PDF TEMPLATE
    // ----------------------------------------------------------------------
    getDefaultStaffLeaveSettings() {
        return {
            quotas: {
                PH: 13,
                V: 6,
                CO: 6,
                S: 30,
                wo: 0
            },
            visibleTypes: {
                PH: true,
                V: true,
                CO: true,
                S: true,
                wo: false
            },
            showCyclePeriod: true,
            showTotalUsed: true,
            rules: this.getDefaultLeaveRules()
        };
    }

    getDefaultLeaveRules() {
        const allDays = { MON: true, TUE: true, WED: true, THU: true, FRI: true, SAT: true, SUN: true };
        return {
            PH: {
                key: "PH",
                code: "PH",
                name: "วันหยุดตามประเพณี",
                description: "วันหยุดนักขัตฤกษ์/ประเพณีตามประกาศ (กฎหมายแรงงาน ม.29 ไม่น้อยกว่า 13 วัน/ปี จ่ายค่าจ้างปกติ)",
                bg: "#dc2626",
                color: "#ffffff",
                payAction: "pay",        // 'pay' | 'no_pay' | 'deduct'
                paySubMode: "normal",    // 'normal' | 'multiply'
                payMultiplier: 1.0,
                deductSubMode: "normal", // 'normal' | 'fixed'
                deductAmount: 0,
                allowedDays: { ...allDays },
                weekdayCost: 1,
                weekendCost: 2,
                holidayCost: 2,
                minTenureDays: 0,
                requireMedCertDays: 0
            },
            V: {
                key: "V",
                code: "V",
                name: "วันลาพักร้อน",
                description: "วันหยุดพักผ่อนประจำปี (กฎหมายแรงงาน ม.30 อายุงานครบ 1 ปี ได้ไม่น้อยกว่า 6 วัน/ปี จ่ายค่าจ้างปกติ)",
                bg: "#dcfce7",
                color: "#166534",
                payAction: "pay",
                paySubMode: "normal",
                payMultiplier: 1.0,
                deductSubMode: "normal",
                deductAmount: 0,
                allowedDays: { ...allDays },
                weekdayCost: 1,
                weekendCost: 2,
                holidayCost: 2,
                minTenureDays: 365,
                requireMedCertDays: 0
            },
            CO: {
                key: "CO",
                code: "CO",
                name: "ลากิจ",
                description: "ลากิจธุระอันจำเป็น / หยุดชดเชย (กฎหมายแรงงาน ม.34 ลากิจจำเป็นอย่างน้อย 3 วันทำงาน/ปี จ่ายค่าจ้างปกติ)",
                bg: "#cffafe",
                color: "#155e75",
                payAction: "pay",
                paySubMode: "normal",
                payMultiplier: 1.0,
                deductSubMode: "normal",
                deductAmount: 0,
                allowedDays: { ...allDays },
                weekdayCost: 1,
                weekendCost: 2,
                holidayCost: 2,
                minTenureDays: 0,
                requireMedCertDays: 0
            },
            S: {
                key: "S",
                code: "S",
                name: "วันลาป่วย",
                description: "ลาป่วยตามอาการจริง (กฎหมายแรงงาน ม.32 & ม.57 จ่ายค่าจ้างปกติไม่เกิน 30 วันทำงาน/ปี; ลาติดกัน ≥ 3 วันขอใบรับรองแพทย์ได้)",
                bg: "#f3e8ff",
                color: "#6b21a8",
                payAction: "pay",
                paySubMode: "normal",
                payMultiplier: 1.0,
                deductSubMode: "normal",
                deductAmount: 0,
                allowedDays: { ...allDays },
                weekdayCost: 1,
                weekendCost: 1,
                holidayCost: 1,
                minTenureDays: 0,
                requireMedCertDays: 3
            },
            wo: {
                key: "wo",
                code: "w/o",
                name: "วันลาหยุดไม่รับค่าจ้าง",
                description: "ลาหยุดโดยไม่รับค่าจ้าง (Leave Without Pay — หักค่าจ้างรายวัน = เงินเดือน ÷ 30)",
                bg: "#f1f5f9",
                color: "#475569",
                payAction: "no_pay",
                paySubMode: "normal",
                payMultiplier: 0,
                deductSubMode: "normal",
                deductAmount: 0,
                allowedDays: { ...allDays },
                weekdayCost: 1,
                weekendCost: 1,
                holidayCost: 1,
                minTenureDays: 0,
                requireMedCertDays: 0
            }
        };
    }

    getStaffLeaveSettings() {
        const def = this.getDefaultStaffLeaveSettings();
        const cur = this.staffLeaveSettings || {};
        const mergedRules = {};
        const defRules = this.getDefaultLeaveRules();
        const curRules = cur.rules || {};
        const allKeys = new Set([...Object.keys(defRules), ...Object.keys(curRules)]);
        allKeys.forEach(k => {
            const base = defRules[k] || {
                key: k,
                code: k,
                name: k,
                description: "",
                bg: "#e2e8f0",
                color: "#0f172a",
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
            const ov = curRules[k] || {};
            mergedRules[k] = {
                ...base,
                ...ov,
                allowedDays: { ...base.allowedDays, ...(ov.allowedDays || {}) }
            };
        });
        return {
            ...def,
            ...cur,
            quotas: { ...def.quotas, ...(cur.quotas || {}) },
            visibleTypes: { ...def.visibleTypes, ...(cur.visibleTypes || {}) },
            rules: mergedRules
        };
    }

    getLeaveRuleForCode(rawCode, symDef = null) {
        const cfg = this.getStaffLeaveSettings();
        const rules = cfg.rules || {};
        const codeStr = String(rawCode || "").trim();
        const upper = codeStr.toUpperCase();
        const lower = codeStr.toLowerCase();
        let key = null;
        if (upper === "PH" || symDef?.leaveType === "PH") key = "PH";
        else if (upper === "V" || symDef?.leaveType === "V") key = "V";
        else if (upper === "CO" || symDef?.leaveType === "CO") key = "CO";
        else if (upper === "S" || symDef?.leaveType === "S") key = "S";
        else if (lower === "w/o" || upper.startsWith("W/O") || symDef?.leaveType === "wo" || symDef?.type === "unpaid") key = "wo";
        else if (symDef?.leaveType && rules[symDef.leaveType]) key = symDef.leaveType;
        else if (rules[codeStr]) key = codeStr;
        else if (rules[upper]) key = upper;
        return key ? (rules[key] || null) : null;
    }

    saveStaffLeaveSettings(nextSettings) {
        const cur = this.getStaffLeaveSettings();
        const nextRules = (nextSettings && nextSettings.rules) ? nextSettings.rules : cur.rules;
        this.staffLeaveSettings = {
            ...cur,
            ...(nextSettings || {}),
            quotas: { ...cur.quotas, ...((nextSettings && nextSettings.quotas) || {}) },
            visibleTypes: { ...cur.visibleTypes, ...((nextSettings && nextSettings.visibleTypes) || {}) },
            rules: nextRules
        };
        this.save();
        return this.staffLeaveSettings;
    }

    getDefaultRosterSymbols() {
        return {
            "M": { code: "M", name: "\u0E01\u0E30\u0E40\u0E0A\u0E49\u0E32 (06:00 - 16:00 \u0E19.)", timeRange: "06:00 - 16:00 \u0E19.", hrs: 10, type: "work", payMode: "rate", multiplier: 1.0, amount: 0, bg: "#dbeafe", color: "#1e40af" },
            "B": { code: "B", name: "\u0E01\u0E30\u0E1A\u0E48\u0E32\u0E22 (12:30 - 22:30 \u0E19.)", timeRange: "12:30 - 22:30 \u0E19.", hrs: 10, type: "work", payMode: "rate", multiplier: 1.0, amount: 0, bg: "#fef3c7", color: "#92400e" },
            "D": { code: "D", name: "\u0E01\u0E30\u0E01\u0E25\u0E32\u0E07\u0E27\u0E31\u0E19 (08:30 - 18:30 \u0E19.)", timeRange: "08:30 - 18:30 \u0E19.", hrs: 10, type: "work", payMode: "rate", multiplier: 1.0, amount: 0, bg: "#e0e7ff", color: "#3730a3" },
            "OT": { code: "OT", name: "\u0E17\u0E33\u0E07\u0E32\u0E19\u0E25\u0E48\u0E27\u0E07\u0E40\u0E27\u0E25\u0E32 (Overtime)", timeRange: "\u0E25\u0E48\u0E27\u0E07\u0E40\u0E27\u0E25\u0E32", hrs: 2, type: "ot", payMode: "rate", multiplier: 1.5, amount: 0, bg: "#fbcfe8", color: "#9d174d" },
            "PH": { code: "PH", name: "\u0E27\u0E31\u0E19\u0E2B\u0E22\u0E38\u0E14\u0E15\u0E32\u0E21\u0E1B\u0E23\u0E30\u0E40\u0E1E\u0E13\u0E35", timeRange: "-", hrs: 0, type: "leave", leaveType: "PH", payMode: "rate", multiplier: 1.0, amount: 0, bg: "#dc2626", color: "#ffffff" },
            "V": { code: "V", name: "\u0E27\u0E31\u0E19\u0E25\u0E32\u0E1E\u0E31\u0E01\u0E23\u0E49\u0E2D\u0E19", timeRange: "-", hrs: 0, type: "leave", leaveType: "V", payMode: "rate", multiplier: 1.0, amount: 0, bg: "#dcfce7", color: "#166534" },
            "CO": { code: "CO", name: "\u0E25\u0E32\u0E01\u0E34\u0E08", timeRange: "-", hrs: 0, type: "leave", leaveType: "CO", payMode: "rate", multiplier: 1.0, amount: 0, bg: "#cffafe", color: "#155e75" },
            "S": { code: "S", name: "\u0E27\u0E31\u0E19\u0E25\u0E32\u0E1B\u0E48\u0E27\u0E22", timeRange: "-", hrs: 0, type: "leave", leaveType: "S", payMode: "rate", multiplier: 1.0, amount: 0, bg: "#f3e8ff", color: "#6b21a8" },
            "off": { code: "off", name: "\u0E27\u0E31\u0E19\u0E2B\u0E22\u0E38\u0E14\u0E1B\u0E23\u0E30\u0E08\u0E33\u0E2A\u0E31\u0E1B\u0E14\u0E32\u0E2B\u0E4C", timeRange: "-", hrs: 0, type: "off", payMode: "rate", multiplier: 1.0, amount: 0, bg: "#e11d48", color: "#ffffff" },
            "w/o": { code: "w/o", name: "\u0E27\u0E31\u0E19\u0E25\u0E32\u0E2B\u0E22\u0E38\u0E14\u0E44\u0E21\u0E48\u0E23\u0E31\u0E1A\u0E04\u0E48\u0E32\u0E08\u0E49\u0E32\u0E07", timeRange: "-", hrs: 0, type: "unpaid", leaveType: "wo", payMode: "rate", multiplier: 0, amount: 0, bg: "#f1f5f9", color: "#475569" },
            "CD": { code: "CD", name: "\u0E22\u0E49\u0E32\u0E22\u0E27\u0E31\u0E19\u0E2B\u0E22\u0E38\u0E14", timeRange: "-", hrs: 0, type: "off", payMode: "rate", multiplier: 1.0, amount: 0, bg: "#e2e8f0", color: "#1e293b" }
        };
    }

    getRosterSymbolPresets() {
        return {
            default: { name: "\u0E21\u0E32\u0E15\u0E23\u0E10\u0E32\u0E19\u0E23\u0E49\u0E32\u0E19\u0E01\u0E32\u0E41\u0E1F Nimbus", symbols: this.getDefaultRosterSymbols() }
        };
    }

    getRosterSymbols() {
        if (!this.rosterSymbols || Object.keys(this.rosterSymbols).length === 0) {
            this.rosterSymbols = this.getDefaultRosterSymbols();
        }
        return this.rosterSymbols;
    }

    saveRosterSymbols(symbols) {
        this.rosterSymbols = JSON.parse(JSON.stringify(symbols));
        this.save();
    }

    resetRosterSymbolsToDefault() {
        this.rosterSymbols = this.getDefaultRosterSymbols();
        this.save();
        return this.rosterSymbols;
    }

    loadRosterSymbolPreset(presetId) {
        const presets = this.getRosterSymbolPresets();
        if (presets[presetId]) {
            this.rosterSymbols = JSON.parse(JSON.stringify(presets[presetId].symbols));
            this.save();
            return this.rosterSymbols;
        }
        return this.getRosterSymbols();
    }

    getDefaultRosterPdfTemplate() {
        return {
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
            headerTitle: "NIMBUS",
            headerSubtitle: "COFFEE AND CHILL",
            sectionName: "Nimbus Staff",
            showHeader: true,
            showRemarks: true,
            showLegends: true,
            themeColor: "#93c5fd",
            themeTextColor: "#1e3a8a",
            scale: 2
        };
    }

    getRosterPdfTemplate() {
        if (!this.rosterSettings) this.rosterSettings = {};
        if (!this.rosterSettings.pdfTemplate) {
            this.rosterSettings.pdfTemplate = this.getDefaultRosterPdfTemplate();
        }
        return Object.assign(this.getDefaultRosterPdfTemplate(), this.rosterSettings.pdfTemplate);
    }

    saveRosterPdfTemplate(template) {
        if (!this.rosterSettings) this.rosterSettings = {};
        this.rosterSettings.pdfTemplate = JSON.parse(JSON.stringify(template));
        this.save();
        return this.rosterSettings.pdfTemplate;
    }

    resetRosterPdfTemplate() {
        if (!this.rosterSettings) this.rosterSettings = {};
        this.rosterSettings.pdfTemplate = this.getDefaultRosterPdfTemplate();
        this.save();
        return this.rosterSettings.pdfTemplate;
    }

    // ----------------------------------------------------------------------
    // GEMINI API & GOOGLE APPS SCRIPT BACKEND
    // ----------------------------------------------------------------------
    getGeminiApiKey() {
        return this.geminiApiKey || localStorage.getItem("SMART_POS_GEMINI_API_KEY") || "";
    }

    setGeminiApiKey(key) {
        this.geminiApiKey = (key || "").trim();
        localStorage.setItem("SMART_POS_GEMINI_API_KEY", this.geminiApiKey);
        this.save();
    }

    getGoogleAppsScriptCode() {
        if (this._cachedCodeGs) return this._cachedCodeGs;
        try {
            const b64 = (typeof window !== "undefined" && window.CODE_GS_BASE64) ? window.CODE_GS_BASE64 : ""; if (!b64) return "// กำลังโหลดโค้ด Apps Script กรุณารอสักครู่แล้วเปิดหน้าต่างนี้อีกครั้ง";
            const binString = atob(b64);
            const bytes = Uint8Array.from(binString, (m) => m.codePointAt(0));
            this._cachedCodeGs = new TextDecoder().decode(bytes);
            return this._cachedCodeGs;
        } catch (e) {
            console.error("Error decoding Code.gs:", e);
            return "";
        }
    }

    // ----------------------------------------------------------------------
    // CSV EXPORT & BACKUP
    // ----------------------------------------------------------------------
    arrayToCSV(headersOrRows, maybeRows = null) {
        let headers = headersOrRows;
        let rows = maybeRows;
        // Support 1-argument arrayToCSV(rowsArray) where rows is array of arrays or array of objects
        if (rows === null && Array.isArray(headersOrRows)) {
            if (headersOrRows.length === 0) return "\ufeff";
            if (Array.isArray(headersOrRows[0])) {
                return "\ufeff" + headersOrRows.map(row =>
                    row.map(cell => `"${String(cell !== undefined && cell !== null ? cell : "").replace(/"/g, '""')}"`).join(",")
                ).join("\r\n");
            }
            headers = Object.keys(headersOrRows[0]);
            rows = headersOrRows;
        }
        const csvLines = [];
        csvLines.push((headers || []).map(h => `"${String(h).replace(/"/g, '""')}"`).join(","));
        (rows || []).forEach(r => {
            const line = (headers || []).map(h => {
                const val = r[h] !== undefined && r[h] !== null ? String(r[h]) : "";
                return `"${val.replace(/"/g, '""')}"`;
            }).join(",");
            csvLines.push(line);
        });
        return "\ufeff" + csvLines.join("\r\n");
    }

    generateGoogleSheetsData() {
        const catMap = {};
        (this.categories || []).forEach(c => {
            if (c && c.id) catMap[c.id] = c.name || c.id;
        });
        const nowIso = new Date().toISOString();

        // Sheet 1: เมนูสินค้าและสต็อก — exact schema matching SMART POS DATABASE sheet
        const sheet1Rows = [
            ["รหัสสินค้า", "ชื่อสินค้า", "หมวดหมู่", "ราคาขาย (บาท)", "ต้นทุน (บาท)", "จำนวนคงเหลือ (สต็อก)", "ตัดสต็อกอัตโนมัติ", "สถานะการขาย", "Timestamp", "รหัส SKU"],
            ...(this.products || []).map(p => [
                p.id || "",
                p.name || "",
                catMap[p.category] || p.category || "",
                Number(p.price || 0).toFixed(2),
                Number(p.cost || 0).toFixed(2),
                Number(p.stock || 0).toFixed(2),
                p.trackStock === true ? "เปิด" : "ปิด",
                p.isActive === false ? "ปิดขาย" : "พร้อมขาย",
                p.updatedAt || nowIso,
                p.sku || ""
            ])
        ];
        const sheet2Rows = [
            ["รหัสกลุ่มตัวเลือก", "ชื่อกลุ่มตัวเลือก", "เลือกได้หลายอย่าง", "ตัวเลือก (ชื่อ:ราคาเพิ่ม)"],
            ...(this.productOptions || []).map(g => [
                g.id || "",
                g.name || "",
                g.allowMultiple ? "ใช่" : "ไม่",
                (g.choices || []).map(c => `${c.name}:${c.priceExtra || 0}`).join(" | ")
            ])
        ];
        return {
            shopInfo: this.shopInfo,
            orders: this.orders,
            products: this.products,
            accountingEntries: this.accountingEntries,
            expenseInvoices: this.expenseInvoices,
            sheet1: { rows: sheet1Rows },
            sheet2: { rows: sheet2Rows }
        };
    }
}

// Global Store Instance
window.posStore = new POSStore();
window.store = window.posStore;
