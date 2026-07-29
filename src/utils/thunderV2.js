const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');

/**
 * Thunder Solution API v2 Slip Verification Service
 * Endpoint: POST https://api.thunder.in.th/v2/verify/bank
 * Strictly enforces all 11+ Fail-Closed security criteria.
 */
async function verifySlipThunderV2({ filePath, fileName, mimeType, orderId, expectedAmountSatang, orderCreatedAt }) {
  const apiKey = process.env.THUNDER_API_KEY || process.env.SLIP_API_KEY;

  if (!apiKey) {
    return {
      success: false,
      errorCode: 'MISSING_API_KEY',
      errorDetail: 'THUNDER_API_KEY (or legacy SLIP_API_KEY) is not configured in backend environment variables'
    };
  }

  const formData = new FormData();
  // Field name MUST be 'image', NOT 'files'
  formData.append('image', fs.createReadStream(filePath), {
    filename: fileName,
    contentType: mimeType
  });
  formData.append('remark', orderId);
  formData.append('matchAccount', 'true');
  formData.append('matchAmount', expectedAmountSatang.toString());
  formData.append('checkDuplicate', 'true');

  try {
    const res = await axios.post('https://api.thunder.in.th/v2/verify/bank', formData, {
      headers: {
        ...formData.getHeaders(),
        'Authorization': `Bearer ${apiKey}`
      },
      timeout: 10000 // 10 seconds timeout
    });

    if (res.status !== 200) {
      return {
        success: false,
        errorCode: `HTTP_STATUS_${res.status}`,
        errorDetail: `Thunder API returned non-200 status code: ${res.status}`
      };
    }

    const body = res.data;
    if (!body || body.success !== true) {
      const errCode = body?.code || body?.message || 'THUNDER_FAILED';
      if (errCode === 'SLIP_PENDING') {
        return {
          success: false,
          errorCode: 'SLIP_PENDING',
          statusText: 'pending_review',
          errorDetail: 'สลิปอยู่ระหว่างรอดำเนินการจากธนาคาร กรุณารอสักครู่แล้วลองใหม่'
        };
      }
      return {
        success: false,
        errorCode: errCode,
        errorDetail: body?.message || 'Thunder API failed to verify slip'
      };
    }

    const data = body.data;
    if (!data) {
      return {
        success: false,
        errorCode: 'MISSING_DATA_FIELD',
        errorDetail: 'Thunder API response missing data field'
      };
    }

    // ─── STRICT FAIL-CLOSED VERIFICATION CRITERIA (ALL MUST PASS) ───────────

    // 1. Anti-Duplicate Check
    if (data.isDuplicate === true) {
      return {
        success: false,
        errorCode: 'SLIP_DUPLICATE',
        isDuplicate: true,
        errorDetail: 'สลิปนี้ถูกสแกนในระบบ Thunder ไปแล้ว (isDuplicate: true)'
      };
    }

    // 2. Matched Receiving Account Check
    if (data.matchedAccount === null || data.matchedAccount === undefined) {
      return {
        success: false,
        errorCode: 'ACCOUNT_NOT_MATCHED',
        errorDetail: 'บัญชีผู้รับเงินไม่ตรงกับบัญชีที่ลงทะเบียนไว้ในระบบ Thunder'
      };
    }

    // 3. Amount Matched Flag Check
    if (data.isAmountMatched !== true) {
      return {
        success: false,
        errorCode: 'AMOUNT_NOT_MATCHED',
        isAmountMatched: false,
        errorDetail: 'ยอดเงินในสลิปไม่ตรงกับยอดของคำสั่งซื้อ'
      };
    }

    const rawSlip = data.rawSlip || data.slip || {};
    const transRef = rawSlip.transRef || data.transRef || data.ref;

    // 4. transRef existence check
    if (!transRef || typeof transRef !== 'string' || transRef.trim() === '') {
      return {
        success: false,
        errorCode: 'MISSING_TRANS_REF',
        errorDetail: 'สลิปขาดหมายเลขอ้างอิงรายการ (transRef)'
      };
    }

    // 5. Amount Integer Satang Verification
    const slipAmountFloat = parseFloat(rawSlip.amount?.amount || data.amount || 0);
    const amountInSlipSatang = Math.round(slipAmountFloat * 100);

    if (amountInSlipSatang !== expectedAmountSatang) {
      return {
        success: false,
        errorCode: 'SATANG_AMOUNT_MISMATCH',
        amountInSlipSatang,
        expectedAmountSatang,
        errorDetail: `ยอดเงินในสลิป (${slipAmountFloat} บาท) ไม่ตรงกับคำสั่งซื้อ (${expectedAmountSatang / 100} บาท)`
      };
    }

    // 6. Currency Check (Must be THB if returned)
    const currency = rawSlip.amount?.currency || data.currency;
    if (currency && currency.toUpperCase() !== 'THB') {
      return {
        success: false,
        errorCode: 'INVALID_CURRENCY',
        errorDetail: `สกุลเงินไม่ถูกต้อง: ${currency} (ต้องเป็น THB)`
      };
    }

    // 7. Date & Time Validation
    const slipDateRaw = rawSlip.date || data.date || data.dateTime;
    if (!slipDateRaw) {
      return {
        success: false,
        errorCode: 'MISSING_SLIP_DATE',
        errorDetail: 'ไม่พบวันเวลาบนสลิป'
      };
    }

    const slipTime = new Date(slipDateRaw).getTime();
    if (isNaN(slipTime)) {
      return {
        success: false,
        errorCode: 'INVALID_SLIP_DATE_FORMAT',
        errorDetail: 'รูปแบบวันเวลาบนสลิปไม่ถูกต้อง'
      };
    }

    const now = Date.now();
    // Cannot be > 5 minutes (300,000 ms) in future
    if (slipTime > now + 5 * 60 * 1000) {
      return {
        success: false,
        errorCode: 'FUTURE_SLIP_TIMESTAMP',
        errorDetail: 'เวลาบนสลิปเป็นเวลาอนาคตเกิน 5 นาที'
      };
    }

    // Cannot be older than order creation window - 15 mins
    const orderTime = orderCreatedAt ? new Date(orderCreatedAt).getTime() : now;
    const oldestAllowed = orderTime - 15 * 60 * 1000;
    if (slipTime < oldestAllowed) {
      return {
        success: false,
        errorCode: 'EXPIRED_SLIP_TIMESTAMP',
        errorDetail: 'สลิปนี้ทำรายการเก่ากว่าเวลาสั่งซื้อเกินกำหนด'
      };
    }

    // ALL 11+ FAIL-CLOSED CONDITIONS PASSED CLEANLY!
    return {
      success: true,
      transRef: transRef.trim(),
      amountInSlipSatang,
      matchedAccountId: data.matchedAccount?.id || data.matchedAccount?.name || 'thunder_matched',
      isDuplicate: false,
      isAmountMatched: true,
      rawSlipData: data
    };

  } catch (err) {
    const status = err.response?.status;
    const msg = err.response?.data?.message || err.message;

    if (err.code === 'ECONNABORTED' || err.message.includes('timeout')) {
      return {
        success: false,
        errorCode: 'THUNDER_TIMEOUT',
        errorDetail: 'การเชื่อมต่อระบบ Thunder หมดเวลา (Timeout)'
      };
    }

    return {
      success: false,
      errorCode: status ? `HTTP_ERROR_${status}` : 'THUNDER_NETWORK_ERROR',
      errorDetail: `Thunder API Error: ${msg}`
    };
  }
}

module.exports = {
  verifySlipThunderV2
};
