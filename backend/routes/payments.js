const express = require('express');
const Razorpay = require('razorpay');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { protect } = require('../middleware/auth');
const Booking = require('../models/Booking');
const Event = require('../models/Event');

const router = express.Router();

// In-memory store for active demo gateway sessions (OTP + expiry)
const pendingDemoSessions = new Map();

const isValidLuhn = (cardDigits) => {
  if (!/^\d{13,19}$/.test(cardDigits)) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = cardDigits.length - 1; i >= 0; i--) {
    let digit = parseInt(cardDigits.charAt(i), 10);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
};

// Lazily initialize Razorpay so missing/placeholder keys do not crash server startup
const getRazorpayClient = () => {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret || keyId.startsWith('your_') || keyId.includes('placeholder')) {
    return null;
  }
  return new Razorpay({ key_id: keyId, key_secret: keySecret });
};

// @route   POST /api/payments/create-order
// @desc    Create payment order for different methods
// @access  Private
router.post('/create-order', protect, async (req, res) => {
  try {
    const { amount, currency = 'INR', paymentMethod } = req.body;

    if (!amount || amount <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Invalid amount'
      });
    }

    if (!['netbanking', 'qr', 'card'].includes(paymentMethod)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid payment method'
      });
    }

    let paymentData = {};

    switch (paymentMethod) {
      case 'card':
        const razorpay = getRazorpayClient();
        if (!razorpay) {
          const mockOrderId = `order_mock_${Date.now()}`;
          pendingDemoSessions.set(mockOrderId, {
            method: 'card',
            amount,
            otp: null,
            expiresAt: Date.now() + 15 * 60 * 1000
          });
          paymentData = {
            orderId: mockOrderId,
            amount: amount * 100,
            currency,
            key: 'mock_key',
            mockMode: true
          };
          break;
        }
        // Create Razorpay order for card payments
        const order = await razorpay.orders.create({
          amount: amount * 100, // Convert to paise
          currency,
          receipt: `receipt_${Date.now()}`,
          payment_capture: 1
        });
        
        paymentData = {
          orderId: order.id,
          amount: order.amount,
          currency: order.currency,
          key: process.env.RAZORPAY_KEY_ID
        };
        break;

      case 'netbanking':
        // Generate mock net banking details
        const nbTxnId = `NB${Date.now()}${Math.random().toString(36).substr(2, 6).toUpperCase()}`;
        pendingDemoSessions.set(nbTxnId, {
          method: 'netbanking',
          amount,
          otp: null,
          expiresAt: Date.now() + 15 * 60 * 1000
        });
        paymentData = {
          bankOptions: [
            { code: 'SBI', name: 'State Bank of India', logo: '🏦' },
            { code: 'HDFC', name: 'HDFC Bank', logo: '🏛️' },
            { code: 'ICICI', name: 'ICICI Bank', logo: '🏪' },
            { code: 'AXIS', name: 'Axis Bank', logo: '🏢' },
            { code: 'KOTAK', name: 'Kotak Mahindra Bank', logo: '🏬' },
            { code: 'PNB', name: 'Punjab National Bank', logo: '🏦' }
          ],
          transactionId: nbTxnId,
          amount,
          currency
        };
        break;

      case 'qr':
        // Generate mock QR code data
        const qrData = {
          merchantId: 'ETICKET@UPI',
          amount,
          transactionId: `QR${Date.now()}${Math.random().toString(36).substr(2, 6).toUpperCase()}`,
          note: 'E-Ticket Booking Payment'
        };
        pendingDemoSessions.set(qrData.transactionId, {
          method: 'qr',
          amount,
          expiresAt: Date.now() + 15 * 60 * 1000
        });
        
        const upiUri = `upi://pay?pa=${qrData.merchantId}&pn=E-Ticket Portal&am=${amount}&cu=${currency}&tn=${encodeURIComponent(qrData.note)}&tr=${qrData.transactionId}`;
        const qrImageDataUrl = await QRCode.toDataURL(upiUri, { width: 220, margin: 2 });

        paymentData = {
          qrString: upiUri,
          qrImageDataUrl,
          transactionId: qrData.transactionId,
          amount,
          currency,
          merchantId: qrData.merchantId
        };
        break;
    }

    res.json({
      success: true,
      paymentMethod,
      paymentData
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error creating payment order',
      error: error.message
    });
  }
});

// @route   POST /api/payments/send-demo-otp
// @desc    Generate a 6-digit demo OTP for card or netbanking sandbox testing
// @access  Private
router.post('/send-demo-otp', protect, (req, res) => {
  const { sessionId } = req.body || {};
  const session = pendingDemoSessions.get(sessionId);
  if (!session || session.expiresAt < Date.now()) {
    return res.status(400).json({
      success: false,
      message: 'Payment session expired. Please restart payment.'
    });
  }
  const otp = String(Math.floor(100000 + Math.random() * 900000));
  session.otp = otp;
  pendingDemoSessions.set(sessionId, session);
  return res.json({
    success: true,
    message: 'Demo OTP dispatched',
    demoOtp: otp
  });
});

// @route   POST /api/payments/verify
// @desc    Verify payment for different methods
// @access  Private
router.post('/verify', protect, async (req, res) => {
  try {
    const { paymentMethod, paymentData } = req.body;

    let isPaymentValid = false;
    let paymentId = '';
    let failureReason = 'Payment verification failed';

    switch (paymentMethod) {
      case 'card': {
        // Verify Razorpay payment (live HMAC signature or strict demo card + OTP)
        const {
          razorpay_order_id,
          razorpay_payment_id,
          razorpay_signature,
          mockMode,
          cardNumber,
          expiry,
          cvv,
          otp
        } = paymentData || {};

        if (mockMode && razorpay_order_id) {
          const session = pendingDemoSessions.get(razorpay_order_id);
          const cleanCard = String(cardNumber || '').replace(/\s+/g, '');
          if (!isValidLuhn(cleanCard)) {
            failureReason = 'Invalid card number (failed card checksum)';
            break;
          }
          if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(String(expiry || ''))) {
            failureReason = 'Invalid card expiry (expected MM/YY)';
            break;
          }
          if (!/^\d{3,4}$/.test(String(cvv || ''))) {
            failureReason = 'Invalid CVV';
            break;
          }
          if (!session || session.expiresAt < Date.now() || !session.otp) {
            failureReason = 'Please request and enter the Bank Demo OTP first';
            break;
          }
          if (String(otp || '').trim() !== session.otp) {
            failureReason = 'Incorrect Bank OTP';
            break;
          }
          pendingDemoSessions.delete(razorpay_order_id);
          isPaymentValid = true;
          paymentId = razorpay_payment_id || `pay_demo_${Date.now()}`;
          break;
        }

        if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
          break;
        }

        const sign = razorpay_order_id + '|' + razorpay_payment_id;
        const expectedSign = crypto
          .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
          .update(sign.toString())
          .digest('hex');

        if (razorpay_signature === expectedSign) {
          isPaymentValid = true;
          paymentId = razorpay_payment_id;
        }
        break;
      }

      case 'netbanking': {
        const { bankCode, customerId, transactionId, otp } = paymentData || {};
        const session = pendingDemoSessions.get(transactionId);
        if (!bankCode || !customerId || String(customerId).trim().length < 4) {
          failureReason = 'Please enter a valid Bank Customer ID (min 4 chars)';
          break;
        }
        if (!session || session.expiresAt < Date.now() || !session.otp) {
          failureReason = 'Please click Send OTP before verifying Net Banking payment';
          break;
        }
        if (String(otp || '').trim() !== session.otp) {
          failureReason = 'Invalid Net Banking OTP';
          break;
        }
        pendingDemoSessions.delete(transactionId);
        isPaymentValid = true;
        paymentId = transactionId;
        break;
      }

      case 'qr': {
        const { transactionId: qrTransactionId, upiId, utr } = paymentData || {};
        const session = pendingDemoSessions.get(qrTransactionId);
        if (!session || session.expiresAt < Date.now()) {
          failureReason = 'QR payment session expired';
          break;
        }
        if (!upiId || !/^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(String(upiId).trim())) {
          failureReason = 'Enter a valid UPI ID (e.g., name@okicici)';
          break;
        }
        const cleanUtr = String(utr || '').trim();
        if (!/^\d{12}$/.test(cleanUtr) || /^0+$/.test(cleanUtr)) {
          failureReason = 'Enter a valid 12-digit UPI UTR / Reference number';
          break;
        }
        pendingDemoSessions.delete(qrTransactionId);
        isPaymentValid = true;
        paymentId = `${qrTransactionId}_UTR${cleanUtr.slice(-4)}`;
        break;
      }
    }

    if (isPaymentValid) {
      res.json({
        success: true,
        message: 'Payment verified successfully',
        paymentId,
        paymentMethod
      });
    } else {
      res.status(400).json({
        success: false,
        message: failureReason
      });
    }

  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error verifying payment',
      error: error.message
    });
  }
});

// @route   POST /api/payments/simulate-success
// @desc    Simulate successful payment for testing
// @access  Private
router.post('/simulate-success', protect, async (req, res) => {
  try {
    const { paymentMethod, amount } = req.body;
    
    const mockPaymentId = `${paymentMethod.toUpperCase()}_${Date.now()}_${Math.random().toString(36).substr(2, 8).toUpperCase()}`;
    
    // Simulate processing delay
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    res.json({
      success: true,
      message: 'Payment processed successfully',
      paymentId: mockPaymentId,
      paymentMethod,
      amount,
      status: 'SUCCESS'
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Payment simulation failed',
      error: error.message
    });
  }
});

// @route   POST /api/payments/webhook
// @desc    Handle Razorpay webhooks
// @access  Public (but secured with webhook signature)
router.post('/webhook', async (req, res) => {
  try {
    const signature = req.headers['x-razorpay-signature'];
    const body = JSON.stringify(req.body);

    // Verify webhook signature
    const expectedSignature = crypto
      .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
      .update(body)
      .digest('hex');

    if (signature !== expectedSignature) {
      return res.status(400).json({
        success: false,
        message: 'Invalid webhook signature'
      });
    }

    const event = req.body.event;
    const payment = req.body.payload.payment.entity;

    switch (event) {
      case 'payment.captured':
        // Update booking status
        await Booking.findOneAndUpdate(
          { paymentId: payment.id },
          { 
            paymentStatus: 'SUCCESS',
            status: 'CONFIRMED'
          }
        );
        break;

      case 'payment.failed':
        // Handle failed payment
        await Booking.findOneAndUpdate(
          { paymentId: payment.id },
          { 
            paymentStatus: 'FAILED',
            status: 'CANCELLED'
          }
        );
        break;
    }

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Webhook processing failed',
      error: error.message
    });
  }
});

module.exports = router;