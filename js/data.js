/* ==========================================================================
   SMART POS - DEMO PRESET DATA (Café, Restaurant, Retail)
   ========================================================================== */

const INITIAL_PRESETS = {
    // ☕ 1. CAFÉ / COFFEE SHOP PRESET
    cafe: {
        shopInfo: {
            name: "Smart Café & Roastery",
            branch: "สาขา สุขุมวิท 21",
            phone: "02-123-4567",
            taxId: "0105562012345",
            promptPay: "0812345678",
            promptPayName: "Smart Café & Roastery",
            vatRate: 7,
            receiptFooter: "ขอบคุณที่แวะมาเติมความสดชื่นครับ ☕",
            paymentMethods: [
                { id: "cash", name: "เงินสด (Cash)", icon: "banknote", enabled: true, isSystem: true },
                { id: "promptpay", name: "สแกน PromptPay", icon: "qr-code", enabled: true, isSystem: true },
                { id: "card", name: "บัตรเครดิต / EDC", icon: "credit-card", enabled: true, isSystem: true }
            ]
        },
        categories: [
            { id: "cat_all", name: "ทั้งหมด", icon: "grid" },
            { id: "cat_coffee", name: "กาแฟ (Coffee)", icon: "coffee" },
            { id: "cat_tea", name: "ชา และ ชานม", icon: "cup-soda" },
            { id: "cat_bakery", name: "เบเกอรี่ และ เค้ก", icon: "cake" },
            { id: "cat_snack", name: "ของทานเล่น", icon: "cookie" }
        ],
        products: [
            { id: "p1", sku: "CF-01", name: "เอสเพรสโซ่ร้อน (Hot Espresso)", category: "cat_coffee", price: 55, stock: 99, icon: "☕" },
            { id: "p2", sku: "CF-02", name: "อเมริกาโน่เย็น (Iced Americano)", category: "cat_coffee", price: 65, stock: 85, icon: "🧊" },
            { id: "p3", sku: "CF-03", name: "ลาเต้เย็น (Iced Latte)", category: "cat_coffee", price: 75, stock: 60, icon: "🥛" },
            { id: "p4", sku: "CF-04", name: "คาปูชิโน่เย็น (Iced Cappuccino)", category: "cat_coffee", price: 75, stock: 42, icon: "☕" },
            { id: "p5", sku: "CF-05", name: "เดอร์ตี้คอฟฟี่ (Dirty Coffee)", category: "cat_coffee", price: 90, stock: 30, icon: "🥛" },
            { id: "p6", sku: "CF-06", name: "มัทฉะลาเต้เย็น (Matcha Latte)", category: "cat_tea", price: 85, stock: 50, icon: "🍵" },
            { id: "p7", sku: "CF-07", name: "ชาไทยเย็น (Thai Milk Tea)", category: "cat_tea", price: 60, stock: 75, icon: "🧋" },
            { id: "p8", sku: "CF-08", name: "ชานมไต้หวันไข่มุก", category: "cat_tea", price: 65, stock: 40, icon: "🧋" },
            { id: "p9", sku: "BK-01", name: "ครัวซองต์เนยสด (Butter Croissant)", category: "cat_bakery", price: 70, stock: 25, icon: "🥐" },
            { id: "p10", sku: "BK-02", name: "เค้กช็อกโกแลตหน้านุ่ม", category: "cat_bakery", price: 95, stock: 15, icon: "🍰" },
            { id: "p11", sku: "BK-03", name: "บลูเบอร์รี่ชีสพาย", category: "cat_bakery", price: 110, stock: 12, icon: "🥧" },
            { id: "p12", sku: "SN-01", name: "คุกกี้ช็อกโกแลตชิพ", category: "cat_snack", price: 45, stock: 50, icon: "🍪" }
        ],
        productOptions: [
            {
                id: "opt_sweetness",
                name: "ระดับความหวาน",
                allowMultiple: false,
                choices: [
                    { id: "c_s100", name: "หวานปกติ (100%)", priceExtra: 0 },
                    { id: "c_s50", name: "หวานน้อย (50%)", priceExtra: 0 },
                    { id: "c_s25", name: "หวานน้อยมาก (25%)", priceExtra: 0 },
                    { id: "c_s0", name: "ไม่หวาน (0%)", priceExtra: 0 }
                ],
                applicableCategories: ["cat_coffee", "cat_tea"],
                applicableProducts: []
            },
            {
                id: "opt_roast",
                name: "ระดับการคั่ว",
                allowMultiple: false,
                choices: [
                    { id: "c_r_med", name: "คั่วกลาง (Medium Roast)", priceExtra: 0 },
                    { id: "c_r_dark", name: "คั่วเข้ม (Dark Roast)", priceExtra: 0 },
                    { id: "c_r_light", name: "คั่วอ่อน (Light Roast)", priceExtra: 10 }
                ],
                applicableCategories: ["cat_coffee"],
                applicableProducts: []
            },
            {
                id: "opt_ice",
                name: "ตัวเลือกน้ำแข็ง",
                allowMultiple: false,
                choices: [
                    { id: "c_ice_normal", name: "ใส่น้ำแข็งปกติ", priceExtra: 0 },
                    { id: "c_ice_sep", name: "แยกน้ำแข็ง", priceExtra: 5 },
                    { id: "c_no_ice", name: "ไม่ใส่น้ำแข็ง", priceExtra: 0 }
                ],
                applicableCategories: ["cat_coffee", "cat_tea"],
                applicableProducts: []
            },
            {
                id: "opt_topping",
                name: "ท็อปปิ้ง และ น้ำเชื่อมเพิ่มเติม",
                allowMultiple: true,
                choices: [
                    { id: "c_t_vanilla", name: "Vanilla Syrup", priceExtra: 15 },
                    { id: "c_t_caramel", name: "Caramel Syrup", priceExtra: 15 },
                    { id: "c_t_shot", name: "เพิ่ม Espresso Shot", priceExtra: 20 },
                    { id: "c_t_boba", name: "เพิ่ม ไข่มุก", priceExtra: 10 }
                ],
                applicableCategories: ["cat_coffee", "cat_tea"],
                applicableProducts: []
            }
        ]
    },

    // 🍔 2. RESTAURANT PRESET
    restaurant: {
        shopInfo: {
            name: "อร่อยดี Kitchen และ Bar",
            branch: "สาขา สีลม",
            phone: "02-987-6543",
            taxId: "0105562099999",
            promptPay: "0898765432",
            vatRate: 7,
            receiptFooter: "ขอบคุณที่มาอุดหนุน อร่อยดี กิชเช่น ทานให้อร่อยครับ!"
        },
        categories: [
            { id: "cat_all", name: "ทั้งหมด", icon: "grid" },
            { id: "cat_main", name: "จานหลัก (Main)", icon: "utensils" },
            { id: "cat_noodle", name: "เมนูก๋วยเตี๋ยว", icon: "soup" },
            { id: "cat_drink", name: "เครื่องดื่ม และ น้ำซ่า", icon: "glass-water" },
            { id: "cat_dessert", name: "ของหวาน", icon: "ice-cream" }
        ],
        products: [
            { id: "r1", sku: "RES-01", name: "ข้าวผัดกระเพราเนื้อไข่ดาว", category: "cat_main", price: 95, stock: 100, icon: "🍳" },
            { id: "r2", sku: "RES-02", name: "ข้าวผัดกุ้งสดจานใหญ่", category: "cat_main", price: 120, stock: 80, icon: "🍤" },
            { id: "r3", sku: "RES-03", name: "ต้มยำกุ้งน้ำข้น", category: "cat_main", price: 180, stock: 40, icon: "🍲" },
            { id: "r4", sku: "RES-04", name: "ผัดไทยกุ้งสด", category: "cat_noodle", price: 90, stock: 65, icon: "🍝" },
            { id: "r5", sku: "RES-05", name: "สปาเก็ตตี้คาโบนาร่า", category: "cat_noodle", price: 150, stock: 30, icon: "🍝" },
            { id: "r6", sku: "RES-06", name: "โค้กป๋อง + น้ำแข็ง", category: "cat_drink", price: 25, stock: 150, icon: "🥤" },
            { id: "r7", sku: "RES-07", name: "น้ำเปล่าเย็น", category: "cat_drink", price: 15, stock: 200, icon: "💧" },
            { id: "r8", sku: "RES-08", name: "ข้าวเหนียวมะม่วงชุดเล็ก", category: "cat_dessert", price: 90, stock: 20, icon: "🥭" }
        ]
    },

    // 🛍️ 3. RETAIL STORE PRESET
    retail: {
        shopInfo: {
            name: "Smart Mini Mart",
            branch: "สาขา อารีย์",
            phone: "02-555-1122",
            taxId: "0105562088888",
            promptPay: "0855511223",
            vatRate: 7,
            receiptFooter: "ขอบคุณที่เลือกซื้อสินค้ากับ Smart Mini Mart"
        },
        categories: [
            { id: "cat_all", name: "ทั้งหมด", icon: "grid" },
            { id: "cat_grocery", name: "ของใช้ทั่วไป", icon: "shopping-bag" },
            { id: "cat_beverage", name: "เครื่องดื่มสำเร็จรูป", icon: "cup-soda" },
            { id: "cat_snacks", name: "ขนมขบเคี้ยว", icon: "popcorn" }
        ],
        products: [
            { id: "rt1", sku: "8850001001", name: "น้ำแร่ธรรมชาติ 600ml", category: "cat_beverage", price: 12, stock: 300, icon: "🍾" },
            { id: "rt2", sku: "8850001002", name: "ชาเขียวรสต้นตำรับ", category: "cat_beverage", price: 20, stock: 120, icon: "🍵" },
            { id: "rt3", sku: "8850001003", name: "มันฝรั่งทอดกรอบรสเกลือ", category: "cat_snacks", price: 30, stock: 95, icon: "🥔" },
            { id: "rt4", sku: "8850001004", name: "บิสกิตสอดไส้ช็อกโกแลต", category: "cat_snacks", price: 25, stock: 70, icon: "🍪" },
            { id: "rt5", sku: "8850001005", name: "ทิชชู่พกพา pack 3", category: "cat_grocery", price: 35, stock: 50, icon: "🧻" }
        ]
    }
};
