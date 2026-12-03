const express = require('express');
const path = require('path');
const router = express.Router();
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const cloudinary = require('../config/cloudinary');
const Company = require('../models/Company');
const authMiddleware = require('../middleware/authMiddleware');
const logAction = require('../utils/auditLogger');
const { sendEmail, EmailTemplates } = require('../utils/emailService');
const { getCompanySubscriptionHistory } = require('../services/subscriptionHistoryService');

const MAX_LOGO_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const logoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_LOGO_SIZE_BYTES }
});

const authorizeBrandingAdmin = async (req, res) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!token || token === 'null' || token === 'undefined') {
    res.status(401).json({ message: 'Authentication required. Please log in again.' });
    return null;
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET || 'fallback_secret_key_123');
  } catch (err) {
    res.status(401).json({ message: 'Session expired. Please log in again.' });
    return null;
  }

  if (!decoded?.userId || !mongoose.isValidObjectId(decoded.userId)) {
    res.status(401).json({ message: 'Invalid authentication token.' });
    return null;
  }

  const User = require('../models/User');
  const authenticatedUser = await User.findById(decoded.userId);
  if (!authenticatedUser) {
    res.status(404).json({ message: 'Authenticated user not found.' });
    return null;
  }

  if (authenticatedUser.isActive === false || authenticatedUser.status === 'Inactive' || authenticatedUser.status === 'Blocked') {
    res.status(403).json({ message: 'Your account is not active.' });
    return null;
  }

  const normalizedRole = String(authenticatedUser.role || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ');

  if (normalizedRole !== 'super admin') {
    res.status(403).json({ message: 'Forbidden: Only Super Admin can update branding.' });
    return null;
  }

  const companyCode = String(authenticatedUser.companyId || req.companyId || '').toUpperCase();
  const company = await Company.findOne({ code: companyCode });
  if (!company) {
    res.status(404).json({ message: 'Company not found.' });
    return null;
  }

  if (!['Standard', 'Enterprise'].includes(company.subscription)) {
    res.status(403).json({ message: 'Custom branding requires Standard or Enterprise plan.' });
    return null;
  }

  return { authenticatedUser, company };
};

const detectValidLogoType = (buffer, mimetype = '', originalname = '') => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    return null;
  }

  // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { format: 'png', isSvg: false, unsafe: false };
  }

  // JPEG / JPG magic bytes: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { format: 'jpg', isSvg: false, unsafe: false };
  }

  // SVG validation via content inspection + XSS checks
  const ext = path.extname(originalname || '').toLowerCase();
  const lowerMime = String(mimetype || '').toLowerCase();
  if (ext === '.svg' || lowerMime === 'image/svg+xml') {
    if (buffer.includes(0x00)) {
      return null;
    }
    const text = buffer.toString('utf8').trim();
    const hasSvgRoot = /^(?:<\?xml[^>]*\?>\s*)?(?:<!DOCTYPE[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg\b[\s\S]*<\/svg>\s*$/i.test(text);
    if (!hasSvgRoot) {
      return null;
    }

    const dangerousSvgPattern = /<\s*(script|foreignObject|iframe|object|embed|applet)\b|on[a-z]+\s*=|javascript\s*:|vbscript\s*:|data\s*:\s*text\/html/i;
    if (dangerousSvgPattern.test(text)) {
      return { format: 'svg', isSvg: true, unsafe: true };
    }

    return { format: 'svg', isSvg: true, unsafe: false };
  }

  return null;
};

const uploadBufferToCloudinary = (buffer, options) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(options, (error, result) => {
      if (error) return reject(error);
      return resolve(result);
    });
    stream.end(buffer);
  });

router.use(authMiddleware);

// GET current company details
router.get('/me', async (req, res) => {
  try {
    if (req.companyId === 'SYSTEM') {
      return res.json({
        _id: 'SYSTEM',
        companyName: 'System Administration',
        subscription: 'Enterprise',
        status: 'Active',
        subscriptionExpiresAt: new Date(2099, 11, 31)
      });
    }

    const company = await Company.findOne({ code: req.companyId });
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    res.json({
      _id: company._id,
      companyId: company.code,
      companyName: company.name,
      subscription: company.subscription,
      status: company.status,
      expiryDate: company.subscriptionExpiresAt,
      createdAt: company.createdAt
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST request an upgrade from the SaaS Super Admin
router.post('/request-upgrade', async (req, res) => {
  try {
    const { requestedPlan, amount, durationDays } = req.body;

    if (!requestedPlan || !amount || !durationDays) {
      return res.status(400).json({ message: 'Missing required upgrade details' });
    }

    const Company = require('../models/Company');
    const Notification = require('../models/Notification');
    const UpgradeRequest = require('../models/UpgradeRequest');

    const company = await Company.findOne({ code: req.companyId });
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    // Create Upgrade Request record
    const upgradeReq = await UpgradeRequest.create({
      companyId: company.code,
      companyName: company.name,
      requestedPlan,
      amount,
      durationDays,
      status: 'Pending',
      requestedBy: req.userId || 'System'
    });

    // Send a notification to the SaaS Super Admin (SYSTEM)
    const newNotif = await Notification.create({
      companyId: 'SYSTEM',
      type: 'info',
      module: 'Subscription',
      title: '📈 Subscription Upgrade Requested',
      message: `${company.name} requested to upgrade to ${requestedPlan} for ₹${amount}.`,
      createdBy: req.userRole || 'System'
    });

    const io = req.app.get('io');
    if (io) {
      io.emit('new_notification', newNotif);
    }

    // Find the company's super admin email to send the confirmation to
    const User = require('../models/User');
    const companyAdmin = await User.findOne({ companyId: company.code, role: 'Super Admin' });
    if (companyAdmin && companyAdmin.email) {
      await sendEmail(companyAdmin.email, EmailTemplates.paymentReceived(company.name, requestedPlan, amount).subject, EmailTemplates.paymentReceived(company.name, requestedPlan, amount).body);
    }

    res.json({ success: true, message: 'Upgrade request sent successfully to the SaaS Administrator.' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST mock-payment to automatically activate subscription (Step 7 & 8)
router.post('/mock-payment', async (req, res) => {
  try {
    const { requestedPlan, amount, durationDays } = req.body;

    if (!requestedPlan || !amount || !durationDays) {
      return res.status(400).json({ message: 'Missing required payment details' });
    }

    const Company = require('../models/Company');
    const Notification = require('../models/Notification');
    const User = require('../models/User');

    const company = await Company.findOne({ code: req.companyId });
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    // Automatically activate the subscription
    company.subscription = requestedPlan;
    company.status = 'Active';

    // Set new expiry date
    const newExpiry = new Date();
    newExpiry.setDate(newExpiry.getDate() + parseInt(durationDays, 10));
    company.subscriptionExpiresAt = newExpiry;
    if (!Array.isArray(company.upgradeHistory)) {
      company.upgradeHistory = [];
    }
    company.upgradeHistory.push({
      plan: requestedPlan,
      startDate: new Date(),
      endDate: newExpiry,
      updatedBy: req.userId || req.userRole || 'System'
    });

    await company.save();

    const numericTotal = Number(amount) || 0;
    const baseAmt = Math.round(numericTotal / 1.18);
    const gstAmt = Math.max(0, numericTotal - baseAmt);
    const Payment = require('../models/Payment');
    await Payment.create({
      invoiceNo: `INV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
      companyId: company.code,
      companyName: company.name,
      plan: requestedPlan,
      amount: baseAmt,
      gst: gstAmt,
      total: numericTotal,
      expiryDate: newExpiry,
      durationDays: parseInt(durationDays, 10),
      processedBy: req.userId || req.userRole || 'System',
      status: 'Paid'
    });

    // Send a notification to the SaaS Super Admin (SYSTEM)
    const newNotif = await Notification.create({
      companyId: 'SYSTEM',
      type: 'success',
      module: 'Subscription',
      title: '✅ Automatic Subscription Activated',
      message: `${company.name} successfully paid ₹${amount} and upgraded to ${requestedPlan} (Valid for ${durationDays} days).`,
      createdBy: req.userRole || 'System'
    });

    const io = req.app.get('io');
    if (io) {
      io.emit('new_notification', newNotif);
    }

    // Email receipt to Company Admin
    const companyAdmin = await User.findOne({ companyId: company.code, role: 'Super Admin' });
    if (companyAdmin && companyAdmin.email) {
      await sendEmail(companyAdmin.email, EmailTemplates.paymentReceived(company.name, requestedPlan, amount).subject, EmailTemplates.paymentReceived(company.name, requestedPlan, amount).body);
    }

    res.json({
      success: true,
      message: 'Payment successful. Subscription is now active.',
      subscription: company.subscription,
      subscriptionExpiresAt: company.subscriptionExpiresAt
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET company usage stats
router.get('/usage', async (req, res) => {
  try {
    const Company = require('../models/Company');
    const User = require('../models/User');
    const Visitor = require('../models/Visitor');
    const BranchSetting = require('../models/BranchSetting');
    const planLimits = require('../config/plans');

    if (req.companyId === 'SYSTEM') {
      return res.json({
        plan: 'Enterprise',
        limits: planLimits['Enterprise'],
        current: { visitors: 0, securityUsers: 0, branches: 0 }
      });
    }

    const company = await Company.findOne({ code: req.companyId });
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    const limits = planLimits[company.subscription] || planLimits['Basic'];

    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const visitorCount = await Visitor.countDocuments({
      companyId: req.companyId,
      createdAt: { $gte: startOfMonth }
    });

    const securityCount = await User.countDocuments({ companyId: req.companyId, role: 'Security' });
    const branchCount = await BranchSetting.countDocuments({ companyId: req.companyId });

    res.json({
      plan: company.subscription,
      limits,
      current: {
        visitors: visitorCount,
        securityUsers: securityCount,
        branches: branchCount
      }
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// PATCH /api/company/branding - Update tenant branding
router.patch('/branding', async (req, res) => {
  try {
    const authResult = await authorizeBrandingAdmin(req, res);
    if (!authResult) return;

    const { authenticatedUser, company } = authResult;
    const { logoUrl, primaryColor } = req.body || {};

    if (primaryColor !== undefined && typeof primaryColor === 'string' && primaryColor.trim() && !/^#[0-9a-fA-F]{6}$/.test(primaryColor.trim())) {
      return res.status(400).json({ message: 'Primary Brand Color must be a valid 6-digit hex color.' });
    }

    if (!company.branding) {
      company.branding = { logoUrl: '', primaryColor: '#1E1B6E' };
    }

    if (logoUrl !== undefined) {
      company.branding.logoUrl = typeof logoUrl === 'string' ? logoUrl.trim() : '';
    }
    if (primaryColor !== undefined && typeof primaryColor === 'string' && primaryColor.trim()) {
      company.branding.primaryColor = primaryColor.trim();
    }

    await company.save();

    await logAction(req, 'Update Branding', 'Configuration', {
      companyId: company.code,
      companyName: company.name,
      userId: authenticatedUser._id,
      userName: authenticatedUser.name,
      role: authenticatedUser.role,
      primaryColor: company.branding.primaryColor,
      description: `Updated branding primaryColor=${company.branding.primaryColor}`
    });

    return res.json({
      logoUrl: company.branding.logoUrl || '',
      primaryColor: company.branding.primaryColor || '#1E1B6E'
    });
  } catch (err) {
    console.error('Update branding error:', err);
    return res.status(500).json({ message: err.message || 'Server error while updating branding.' });
  }
});

// POST /api/company/branding/logo - Upload & save company logo image
router.post('/branding/logo', async (req, res) => {
  try {
    const authResult = await authorizeBrandingAdmin(req, res);
    if (!authResult) return;

    const { authenticatedUser, company } = authResult;

    logoUpload.single('logo')(req, res, async (uploadErr) => {
      try {
        if (uploadErr) {
          if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({ message: 'File size must not exceed 5 MB.' });
          }
          return res.status(400).json({ message: uploadErr.message || 'Failed to process uploaded logo.' });
        }

        if (!req.file || !req.file.buffer) {
          return res.status(400).json({ message: 'Please select a logo file to upload.' });
        }

        if (req.file.size > MAX_LOGO_SIZE_BYTES) {
          return res.status(400).json({ message: 'File size must not exceed 5 MB.' });
        }

        const detected = detectValidLogoType(req.file.buffer, req.file.mimetype, req.file.originalname);
        if (!detected) {
          return res.status(400).json({ message: 'Unsupported file format. Please upload PNG, JPG, JPEG, or SVG.' });
        }

        if (detected.unsafe) {
          return res.status(400).json({ message: 'Unsafe SVG content detected. Scripts and event handlers are not allowed.' });
        }

        if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
          return res.status(500).json({ message: 'Image storage service is not configured.' });
        }

        const { primaryColor } = req.body || {};
        if (primaryColor !== undefined && typeof primaryColor === 'string' && primaryColor.trim() && !/^#[0-9a-fA-F]{6}$/.test(primaryColor.trim())) {
          return res.status(400).json({ message: 'Primary Brand Color must be a valid 6-digit hex color.' });
        }

        const uploadOptions = {
          folder: `fic-vms/${company.code}/branding`,
          public_id: `logo_${uuidv4()}`,
          resource_type: 'image',
          ...(detected.isSvg
            ? { format: 'svg' }
            : { transformation: [{ width: 800, height: 800, crop: 'limit', quality: 'auto' }] })
        };

        const uploadResult = await uploadBufferToCloudinary(req.file.buffer, uploadOptions);
        if (!uploadResult?.secure_url) {
          return res.status(500).json({ message: 'Failed to store logo in image hosting service.' });
        }

        if (!company.branding) {
          company.branding = { logoUrl: '', primaryColor: '#1E1B6E' };
        }
        company.branding.logoUrl = uploadResult.secure_url;
        if (primaryColor !== undefined && typeof primaryColor === 'string' && primaryColor.trim()) {
          company.branding.primaryColor = primaryColor.trim();
        }

        await company.save();

        await logAction(req, 'Upload Company Logo', 'Configuration', {
          companyId: company.code,
          companyName: company.name,
          userId: authenticatedUser._id,
          userName: authenticatedUser.name,
          role: authenticatedUser.role,
          logoUrl: company.branding.logoUrl,
          primaryColor: company.branding.primaryColor,
          description: `Uploaded new company logo (${detected.format.toUpperCase()})`
        });

        return res.json({
          success: true,
          logoUrl: company.branding.logoUrl,
          primaryColor: company.branding.primaryColor || '#1E1B6E'
        });
      } catch (innerErr) {
        console.error('Upload branding logo error:', innerErr);
        return res.status(500).json({ message: innerErr.message || 'Server error while uploading company logo.' });
      }
    });
  } catch (err) {
    console.error('Branding logo route error:', err);
    return res.status(500).json({ message: err.message || 'Server error while uploading company logo.' });
  }
});

// GET /api/company/subscription-history - Fetch payment & activation history for the company
router.get('/subscription-history', async (req, res) => {
  try {
    const records = await getCompanySubscriptionHistory({
      companyId: req.companyId,
      userRole: req.userRole
    });
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.json(records);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
