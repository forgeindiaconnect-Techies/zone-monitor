const express = require('express');
const router = express.Router();
const Razorpay = require('razorpay');
const crypto = require('crypto');
const Payment = require('../models/Payment');
const Company = require('../models/Company');
const authMiddleware = require('../middleware/authMiddleware');
const { getCompanySubscriptionHistory } = require('../services/subscriptionHistoryService');


const getRazorpayConfig = () => ({
  keyId: (process.env.RAZORPAY_KEY_ID || '').trim(),
  keySecret: (process.env.RAZORPAY_KEY_SECRET || '').trim()
});

const getRazorpayClient = () => {
  const { keyId, keySecret } = getRazorpayConfig();
  return new Razorpay({
    key_id: keyId || 'rzp_test_fallback_id',
    key_secret: keySecret || 'fallback_secret'
  });
};

console.log("Razorpay Key Configured:", !!getRazorpayConfig().keyId);
console.log("Razorpay Secret Loaded:", !!getRazorpayConfig().keySecret);

router.use(authMiddleware);

// POST /api/payment/create-order
router.post('/create-order', async (req, res) => {
  try {
    const { amount, plan, durationDays } = req.body;
    const companyId = req.companyId;

    console.log("===== PAYMENT DEBUG =====");
    console.log("User ID:", req.userId);
    console.log("Company ID:", req.companyId);
    console.log("User Role:", req.userRole);
    console.log("Request Body:", req.body);
    console.log("=========================");

    if (!amount || !plan || !durationDays) {
      return res.status(400).json({ message: 'Amount, plan, and durationDays are required' });
    }

    const { keyId, keySecret } = getRazorpayConfig();
    if (!keyId || !keySecret || keyId === 'rzp_test_fallback_id' || keySecret === 'fallback_secret') {
      return res.status(400).json({
        message: 'Razorpay is not configured. Please set valid RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in .env.'
      });
    }

    const company = await Company.findOne({ code: companyId });
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ message: 'Valid payment amount is required' });
    }

    // Razorpay amount is in paise (multiply by 100)
    const options = {
      amount: Math.round(numericAmount * 100),
      currency: 'INR',
      receipt: `rcpt_${companyId}_${Date.now()}`
    };

    const razorpay = getRazorpayClient();
    const order = await razorpay.orders.create(options);

    if (!order) {
      return res.status(500).json({ message: 'Error creating Razorpay order' });
    }

    const baseAmount = Math.round(numericAmount / 1.18);
    const gstAmount = numericAmount - baseAmount;

    // Save initial Payment record as Created
    const payment = new Payment({
      companyId: companyId,
      companyName: company.name,
      plan: plan,
      amount: baseAmount,
      gst: gstAmount,
      total: numericAmount,
      orderId: order.id,
      status: 'Created',
      durationDays: durationDays,
      expiryDate: new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000),
      processedBy: req.userId || 'System'
    });

    await payment.save();

    res.json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId
    });
  } catch (err) {
    console.error("=================================");
    console.error("CREATE ORDER ERROR");
    console.error(err);
    console.error("=================================");

    const rawDescription = err.error?.description || err.message || 'Error creating Razorpay order';
    const isGatewayAuthError = err.statusCode === 401 || String(rawDescription).toLowerCase().includes('authentication failed');

    res.status(isGatewayAuthError ? 502 : 500).json({
      message: isGatewayAuthError
        ? 'Razorpay gateway authentication failed. Please update RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in .env with valid active keys and restart the backend.'
        : rawDescription,
      details: err.error || err.message
    });
  }
});

// POST /api/payment/verify
router.post('/verify', async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    const companyId = req.companyId;

    // Verify Signature
    const { keySecret } = getRazorpayConfig();
    const secret = keySecret || 'fallback_secret';
    const body = razorpay_order_id + "|" + razorpay_payment_id;
    const expectedSignature = crypto
      .createHmac("sha256", secret)
      .update(body.toString())
      .digest("hex");

    const isAuthentic = expectedSignature === razorpay_signature;

    if (!isAuthentic) {
      // Update Payment status to Failed
      await Payment.findOneAndUpdate(
        { orderId: razorpay_order_id },
        { status: 'Failed', paymentId: razorpay_payment_id, signature: razorpay_signature }
      );
      return res.status(400).json({ message: 'Invalid payment signature' });
    }

    // Payment is successful
    const payment = await Payment.findOneAndUpdate(
      { orderId: razorpay_order_id },
      {
        status: 'Paid',
        paymentId: razorpay_payment_id,
        signature: razorpay_signature,
        invoiceNo: `INV-${Date.now()}`
      },
      { new: true }
    );

    if (!payment) {
      return res.status(404).json({ message: 'Payment record not found' });
    }

    // Update Company Subscription
    const company = await Company.findOne({ code: companyId });
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }
    company.subscription = payment.plan;
    company.status = 'Active';
    // Add duration to today
    company.subscriptionExpiresAt = new Date(Date.now() + payment.durationDays * 24 * 60 * 60 * 1000);
    if (!Array.isArray(company.upgradeHistory)) {
      company.upgradeHistory = [];
    }
    company.upgradeHistory.push({
      plan: payment.plan,
      startDate: new Date(),
      endDate: company.subscriptionExpiresAt,
      updatedBy: req.userId || 'Razorpay'
    });
    await company.save();

    res.json({
      message: 'Payment verified successfully',
      payment: payment,
      subscriptionExpiresAt: company.subscriptionExpiresAt
    });

  } catch (err) {
    console.error('Verify payment error:', err);
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// GET /api/payment/history
router.get('/history', async (req, res) => {
  try {
    const records = await getCompanySubscriptionHistory({
      companyId: req.companyId,
      userRole: req.userRole
    });
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.json(records);
  } catch (err) {
    console.error('Fetch payment history error:', err);
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

module.exports = router;
