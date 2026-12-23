/* ==========================================================================
   SMART POS - THAI PROMPTPAY EMVCO QR PAYLOAD GENERATOR
   ========================================================================== */

class PromptPayQR {
    /**
     * Resolve target type and EMVCo subtag (01=Mobile, 02=National/Tax ID, 03=E-Wallet, 04=Bank Account)
     * @param {string} target PromptPay mobile (10 digits), National ID (13 digits), E-Wallet (15 digits), or Bank Account
     */
    static resolveTargetInfo(target) {
        const raw = String(target || '').trim();
        const cleaned = raw.replace(/[^0-9]/g, '');

        if (cleaned.length === 10 && cleaned.startsWith('0')) {
            return {
                valid: true,
                subTag: '01',
                formatted: '0066' + cleaned.substring(1),
                rawDigits: cleaned,
                typeLabel: 'เบอร์พร้อมเพย์ (Mobile)'
            };
        } else if (cleaned.length === 11 && cleaned.startsWith('66')) {
            return {
                valid: true,
                subTag: '01',
                formatted: '00' + cleaned,
                rawDigits: '0' + cleaned.substring(2),
                typeLabel: 'เบอร์พร้อมเพย์ (Mobile)'
            };
        } else if (cleaned.length === 13 && cleaned.startsWith('0066')) {
            return {
                valid: true,
                subTag: '01',
                formatted: cleaned,
                rawDigits: '0' + cleaned.substring(4),
                typeLabel: 'เบอร์พร้อมเพย์ (Mobile)'
            };
        } else if (cleaned.length === 13) {
            return {
                valid: true,
                subTag: '02',
                formatted: cleaned,
                rawDigits: cleaned,
                typeLabel: 'เลขบัตรประชาชน / Tax ID (13 หลัก)'
            };
        } else if (cleaned.length === 15) {
            return {
                valid: true,
                subTag: '03',
                formatted: cleaned,
                rawDigits: cleaned,
                typeLabel: 'E-Wallet ID (15 หลัก)'
            };
        } else if (cleaned.length >= 9 && cleaned.length <= 14) {
            // Bank Account Number (Tag 29 Subtag 04 in EMVCo Credit Transfer)
            return {
                valid: true,
                subTag: '04',
                formatted: cleaned,
                rawDigits: cleaned,
                typeLabel: 'เลขที่บัญชีธนาคาร'
            };
        }

        return {
            valid: false,
            subTag: '01',
            formatted: cleaned || '0066812345678',
            rawDigits: cleaned,
            typeLabel: 'ไม่ระบุ'
        };
    }

    /**
     * Format a Thai mobile number, National ID, E-Wallet, or Bank Account for PromptPay payload
     */
    static formatTarget(target) {
        return this.resolveTargetInfo(target).formatted;
    }

    /**
     * Calculate CRC16-CCITT for EMVCo payload validation (polynomial 0x1021, init 0xFFFF)
     */
    static crc16(data) {
        let crc = 0xFFFF;
        for (let i = 0; i < data.length; i++) {
            crc ^= (data.charCodeAt(i) << 8);
            for (let j = 0; j < 8; j++) {
                if ((crc & 0x8000) !== 0) {
                    crc = ((crc << 1) ^ 0x1021) & 0xFFFF;
                } else {
                    crc = (crc << 1) & 0xFFFF;
                }
            }
        }
        return crc.toString(16).toUpperCase().padStart(4, '0');
    }

    /**
     * Helper to format EMVCo TLV (Tag-Length-Value) string
     */
    static tlv(tag, value) {
        const len = value.length.toString().padStart(2, '0');
        return `${tag}${len}${value}`;
    }

    /**
     * Generate full PromptPay Payload String
     * @param {string} target Mobile, Tax ID, E-Wallet, or Bank Account
     * @param {number} amount Payment total amount
     */
    static generatePayload(target, amount) {
        const info = this.resolveTargetInfo(target);
        
        // Tag 29 Merchant Info (PromptPay AID A000000677010111)
        const aid = this.tlv('00', 'A000000677010111');
        // Tag 01 = Mobile, Tag 02 = Citizen/Tax ID, Tag 03 = E-Wallet, Tag 04 = Bank Account
        const targetTlv = this.tlv(info.subTag, info.formatted);
        const tag29 = this.tlv('29', aid + targetTlv);

        // Core Payload fields
        const numAmount = parseFloat(amount) || 0;
        const p00 = this.tlv('00', '01');                            // Payload Format Indicator
        const p01 = this.tlv('01', numAmount > 0 ? '12' : '11');     // 12 = Dynamic QR (with amount), 11 = Static QR
        const p53 = this.tlv('53', '764');                           // Currency THB (764)
        
        let p54 = '';
        if (numAmount > 0) {
            const formattedAmount = numAmount.toFixed(2);
            p54 = this.tlv('54', formattedAmount);                 // Transaction Amount (Tag 54)
        }
        
        const p58 = this.tlv('58', 'TH');                            // Country Code

        // Assemble without checksum
        const rawPayload = p00 + p01 + tag29 + p53 + p54 + p58 + '6304';
        
        // Compute CRC16-CCITT
        const checksum = this.crc16(rawPayload);

        return rawPayload + checksum;
    }
}

window.PromptPayQR = PromptPayQR;
