const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const RegistrationToken = require('../models/RegistrationToken');
const Visitor = require('../models/Visitor');
const VisitorProfile = require('../models/VisitorProfile');
const User = require('../models/User');
const Notification = require('../models/Notification');
const authMiddleware = require('../middleware/authMiddleware');
const {
  sendPreBookingInvitationWithDetails,
  checkEmailServiceHealth,
  sendRegistrationConfirmation
} = require('../utils/emailService');

// Authenticate all invitation management routes except public visitor token verification/registration
router.use((req, res, next) => {
  if (req.path.startsWith('/verify/') || req.path === '/register') {
    return next();
  }
  return authMiddleware(req, res, next);
});

const getFrontendUrl = (req) => {
  const envUrl = String(process.env.FRONTEND_URL || '').replace(/[\r\n\t]/g, '').trim().replace(/\/+$/, '');
  if (envUrl) {
    return envUrl;
  }
  const originUrl = String(req?.headers?.origin || '').trim().replace(/\/+$/, '');
  if (originUrl && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(originUrl)) {
    return originUrl;
  }
  return 'https://zone-monitor.vercel.app';
};

const buildRegistrationLink = (req, token) => `${getFrontendUrl(req)}/pre-register?token=${token}`;

const buildInvitationTenantFilter = (req, id) => {
  const query = { _id: id };
  const companyId = req.companyId ? String(req.companyId).toUpperCase() : '';
  const isGlobalScope =
    req.userRole === 'SaaS Super Admin' ||
    !companyId ||
    ['ALL', 'SYSTEM', 'FIC001', 'COMP001'].includes(companyId);

  if (!isGlobalScope) {
    query.companyId = companyId;
  }
  return query;
};

const dispatchInvitationEmail = (invitation, registrationLink) => {
  const expiryDateStr = new Date(invitation.expiresAt).toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });
  return sendPreBookingInvitationWithDetails({
    visitorName: invitation.visitorName,
    email: invitation.email,
    registrationLink,
    expiryDate: expiryDateStr,
    companyName: invitation.companyName,
    purpose: invitation.purpose,
    visitDate: invitation.visitDate,
    visitTime: invitation.visitTime,
    branch: invitation.branch
  });
};

// Helper to log audit actions
const logAction = async (req, action, targetModule, details) => {
  try {
    const AuditLog = require('../models/AuditLog');
    await AuditLog.create({
      companyId: req.companyId,
      action,
      module: targetModule,
      performedBy: req.user ? req.user.name : (details.userId || 'System Admin'),
      role: req.user ? req.user.role : 'System',
      ipAddress: req.ip || '127.0.0.1',
      details: typeof details === 'string' ? details : JSON.stringify(details),
      status: details.status || 'Success'
    });
  } catch (e) {
    console.error('AuditLog creation error:', e.message);
  }
};

// 1. Create Pre-Booking Registration & Generate Token / Send Invitation
router.post('/create', async (req, res) => {
  try {
    const { visitorName, email, mobileNumber, companyName, purpose, purposeOfVisit, visitDate, visitTime, branch, visitorCount, notes, dob, hostEmployee, sendEmailNow } = req.body;

    if (!email) {
      return res.status(400).json({ message: 'Email address is required.' });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 48 * 3600 * 1000); // 48 Hours

    const registrationLink = buildRegistrationLink(req, token);

    const newToken = new RegistrationToken({
      token,
      companyId: req.companyId || 'FIC001',
      visitorName: visitorName || 'Valued Visitor',
      email,
      mobileNumber: mobileNumber || '',
      companyName: 'Forge India Connect Private Limited',
      purpose: purpose || purposeOfVisit || 'Business Meeting',
      visitDate: visitDate || new Date().toISOString().split('T')[0],
      visitTime: visitTime || '10:00 AM',
      branch: branch || 'Head Office(KRISHNAGIRI)',
      dob: dob || '',
      hostEmployee: hostEmployee || '',
      notes: notes || '',
      expiresAt,
      status: 'Pending Invitation',
      createdBy: req.user ? req.user.name : 'Admin'
    });

    const savedToken = await newToken.save();

    let emailResult = { sent: false, provider: null, messageId: null, error: null };
    if (sendEmailNow !== false) {
      emailResult = await dispatchInvitationEmail(savedToken, registrationLink);
      if (emailResult.sent) {
        savedToken.status = 'Invitation Sent';
        await savedToken.save();
      }
    }

    await logAction(req, 'Created Pre-Booking Invitation', 'Visitors', {
      email,
      token,
      emailSent: Boolean(emailResult.sent),
      provider: emailResult.provider || undefined,
      error: emailResult.error || undefined,
      status: sendEmailNow === false || emailResult.sent ? 'Success' : 'Warning'
    });

    res.status(201).json({
      success: true,
      invitation: savedToken,
      registrationLink,
      emailSent: Boolean(emailResult.sent),
      provider: emailResult.provider || null,
      messageId: emailResult.messageId || null,
      emailError: emailResult.sent ? null : (emailResult.error || null)
    });
  } catch (err) {
    console.error('Create Invitation Error:', err);
    res.status(500).json({ message: err.message });
  }
});

// 2. Verify Registration Token (Public)
router.get('/verify/:token', async (req, res) => {
  try {
    const registration = await RegistrationToken.findOne({ token: req.params.token });

    if (!registration) {
      return res.status(404).json({ valid: false, message: 'This registration link is invalid or has expired.' });
    }

    if (registration.cancelled) {
      return res.status(400).json({ valid: false, message: 'This registration link has been cancelled by the administrator.' });
    }

    if (registration.used) {
      return res.status(400).json({ valid: false, message: 'This registration link has already been used.' });
    }

    if (new Date() > new Date(registration.expiresAt)) {
      return res.status(400).json({ valid: false, message: 'This registration link is invalid or has expired.' });
    }

    res.json({
      valid: true,
      invitation: {
        visitorName: registration.visitorName,
        email: registration.email,
        mobileNumber: registration.mobileNumber,
        companyName: registration.companyName,
        purpose: registration.purpose,
        visitDate: registration.visitDate,
        visitTime: registration.visitTime,
        branch: registration.branch,
        notes: registration.notes,
        expiresAt: registration.expiresAt
      }
    });
  } catch (err) {
    res.status(500).json({ valid: false, message: 'This registration link is invalid or has expired.' });
  }
});

// 3. Complete Registration & Activate Visitor Account (Public)
router.post('/register', async (req, res) => {
  try {
    const { token, visitorName, mobileNumber, address, companyName, password } = req.body;

    const registration = await RegistrationToken.findOne({ token });
    if (!registration || registration.used || registration.cancelled || new Date() > new Date(registration.expiresAt)) {
      return res.status(400).json({ message: 'This registration link is invalid or has expired.' });
    }

    if (!password || password.length < 4) {
      return res.status(400).json({ message: 'Password is required (minimum 4 characters).' });
    }

    // Hash Password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create or Update User Account for Visitor Login
    let user = await User.findOne({ email: registration.email });
    if (!user) {
      user = new User({
        name: visitorName || registration.visitorName,
        email: registration.email,
        password: hashedPassword,
        role: 'Visitor',
        companyId: registration.companyId,
        companyName: companyName || registration.companyName,
        branch: registration.branch,
        isActive: true
      });
      await user.save();
    } else {
      user.password = hashedPassword;
      user.name = visitorName || registration.visitorName;
      user.isActive = true;
      await user.save();
    }

    // Generate Visit ID & Booking ID
    const lastVisitor = await Visitor.findOne({ companyId: registration.companyId }).sort({ createdAt: -1 });
    let vNum = 1;
    let bNum = 1;
    if (lastVisitor) {
      if (lastVisitor.visitId && lastVisitor.visitId.startsWith('VISIT')) {
        const match = lastVisitor.visitId.match(/\d+$/);
        if (match) vNum = parseInt(match[0], 10) + 1;
      }
      if (lastVisitor.bookingId && lastVisitor.bookingId.startsWith('BK')) {
        const bMatch = lastVisitor.bookingId.match(/\d+$/);
        if (bMatch) bNum = parseInt(bMatch[0], 10) + 1;
      }
    }
    const visitId = `VISIT${vNum.toString().padStart(4, '0')}`;
    const bookingId = `BK${bNum.toString().padStart(6, '0')}`;

    const frontendUrl = process.env.FRONTEND_URL || 'https://zone-monitor.vercel.app';
    const passUrl = `${frontendUrl}/pass/${visitId}`;
    const qrPayload = {
      bookingId,
      visitorId: visitId,
      mobile: mobileNumber || registration.mobileNumber
    };

    // Create Visitor Pass Record
    const visitor = new Visitor({
      companyId: registration.companyId,
      visitorName: visitorName || registration.visitorName,
      email: registration.email,
      mobileNumber: mobileNumber || registration.mobileNumber,
      companyName: companyName || registration.companyName,
      purpose: registration.purpose,
      visitDate: registration.visitDate,
      expectedArrivalTime: registration.visitTime,
      branch: registration.branch,
      visitorCount: registration.visitorCount,
      notes: registration.notes || address || '',
      hostName: registration.hostEmployee || 'Security / Reception',
      hostEmployee: registration.hostEmployee || 'Security / Reception',
      registrationType: 'Pre-Booking',
      visitType: 'PRE_BOOKING',
      isPreBooking: true,
      status: 'Approved',
      bookingId,
      visitId,
      qrCode: passUrl,
      qrPayload,
      approvedBy: 'Pre-Registered'
    });
    const savedVisitor = await visitor.save();

    // Mark token as used
    registration.used = true;
    registration.status = 'Visitor Pass Generated';
    registration.visitorId = savedVisitor._id.toString();
    registration.bookingId = bookingId;
    await registration.save();

    // Send Confirmation Email
    await sendRegistrationConfirmation({
      visitorName: savedVisitor.visitorName,
      email: savedVisitor.email,
      passUrl,
      bookingId,
      companyName: savedVisitor.companyName
    });

    res.json({
      success: true,
      message: 'Registration completed successfully!',
      bookingId,
      visitId,
      passUrl
    });
  } catch (err) {
    console.error('Registration error:', err);
    res.status(500).json({ message: err.message });
  }
});

// 4. List Invitations (Admin)
router.get('/list', async (req, res) => {
  try {
    const { search, status } = req.query;
    let query = {};
    if (req.companyId && req.companyId !== 'ALL' && req.companyId !== 'FIC001' && req.companyId !== 'COMP001') {
      query.companyId = req.companyId;
    }

    if (req.query.branch && req.query.branch !== 'All Branches') {
      const bUpper = req.query.branch.toUpperCase();
      const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      let bRegex = escapeRegExp(req.query.branch);
      if (bUpper.includes('KRISHNAGIRI')) {
        bRegex = `${bRegex}|Krishnagiri|Head Office`;
      }
      query.branch = { $regex: new RegExp(bRegex, 'i') };
    }

    if (status && status !== 'All') {
      query.status = status;
    }

    if (search) {
      query.$or = [
        { visitorName: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
        { companyName: { $regex: search, $options: 'i' } }
      ];
    }

    const invitations = await RegistrationToken.find(query).sort({ createdAt: -1 });
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.json(invitations);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// 5. Resend Invitation Email
router.post('/:id/resend', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid invitation ID.' });
    }

    const invitation = await RegistrationToken.findOne(buildInvitationTenantFilter(req, id));
    if (!invitation) {
      return res.status(404).json({ success: false, message: 'Invitation not found.' });
    }

    if (invitation.used || invitation.cancelled) {
      return res.status(400).json({ success: false, message: 'Cannot send email for a used or cancelled invitation.' });
    }

    if (new Date() > new Date(invitation.expiresAt)) {
      return res.status(400).json({
        success: false,
        expired: true,
        message: 'This invitation link has expired. Please regenerate a new link before sending.'
      });
    }

    if (!invitation.email) {
      return res.status(400).json({ success: false, message: 'Visitor email address is missing on this invitation.' });
    }

    const registrationLink = buildRegistrationLink(req, invitation.token);
    const emailResult = await dispatchInvitationEmail(invitation, registrationLink);

    if (!emailResult.sent) {
      await logAction(req, 'Failed Sending Pre-Booking Invitation', 'Visitors', {
        invitationId: invitation._id,
        email: invitation.email,
        error: emailResult.error,
        details: emailResult.details,
        status: 'Failed'
      });
      return res.status(502).json({
        success: false,
        emailSent: false,
        message: emailResult.error
          ? `Email delivery failed: ${emailResult.error}`
          : 'Email service failed to deliver the invitation. Please verify email configuration or copy/share the registration link directly.',
        emailDetails: emailResult.details || [],
        registrationLink,
        invitation
      });
    }

    invitation.status = 'Invitation Sent';
    await invitation.save();

    await logAction(req, 'Sent Pre-Booking Invitation', 'Visitors', {
      invitationId: invitation._id,
      email: invitation.email,
      provider: emailResult.provider,
      messageId: emailResult.messageId,
      status: 'Success'
    });

    res.json({
      success: true,
      emailSent: true,
      provider: emailResult.provider,
      messageId: emailResult.messageId,
      message: `Invitation email accepted for delivery to ${invitation.email}.`,
      invitation,
      registrationLink
    });
  } catch (err) {
    console.error('Resend Invitation Error:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to send invitation email.' });
  }
});

// 6. Regenerate Token & Resend Link
router.post('/:id/regenerate', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid invitation ID.' });
    }

    const invitation = await RegistrationToken.findOne(buildInvitationTenantFilter(req, id));
    if (!invitation) {
      return res.status(404).json({ success: false, message: 'Invitation not found.' });
    }

    const newToken = crypto.randomBytes(32).toString('hex');
    const newExpiresAt = new Date(Date.now() + 48 * 3600 * 1000);

    invitation.token = newToken;
    invitation.expiresAt = newExpiresAt;
    invitation.used = false;
    invitation.cancelled = false;
    invitation.status = 'Pending Invitation';

    await invitation.save();

    const registrationLink = buildRegistrationLink(req, newToken);
    const emailResult = await dispatchInvitationEmail(invitation, registrationLink);

    if (emailResult.sent) {
      invitation.status = 'Invitation Sent';
      await invitation.save();
    }

    await logAction(req, 'Regenerated Pre-Booking Invitation', 'Visitors', {
      invitationId: invitation._id,
      email: invitation.email,
      emailSent: Boolean(emailResult.sent),
      provider: emailResult.provider || undefined,
      error: emailResult.error || undefined,
      status: emailResult.sent ? 'Success' : 'Failed'
    });

    res.json({
      success: true,
      emailSent: Boolean(emailResult.sent),
      provider: emailResult.provider || null,
      messageId: emailResult.messageId || null,
      emailError: emailResult.sent ? null : (emailResult.error || null),
      message: emailResult.sent
        ? `New registration link generated and emailed to ${invitation.email}.`
        : `New registration link generated, but email delivery failed (${emailResult.error || 'provider error'}). You can copy or share the link manually.`,
      invitation,
      registrationLink
    });
  } catch (err) {
    console.error('Regenerate Invitation Error:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to regenerate invitation.' });
  }
});

// 7. Cancel Invitation
router.post('/:id/cancel', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid invitation ID.' });
    }

    const invitation = await RegistrationToken.findOne(buildInvitationTenantFilter(req, id));
    if (!invitation) return res.status(404).json({ success: false, message: 'Invitation not found.' });

    invitation.cancelled = true;
    invitation.status = 'Cancelled';
    await invitation.save();

    res.json({ success: true, message: 'Invitation cancelled successfully.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 8. Delete All Registration Tokens / Pre-Booking Invitations
const clearAllHandler = async (req, res) => {
  try {
    const result = await RegistrationToken.deleteMany({});
    return res.json({
      success: true,
      message: `Cleared all ${result.deletedCount} invitation records successfully.`
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

router.delete('/clear-all', clearAllHandler);
router.post('/clear-all', clearAllHandler);

// Check Email Provider Health (Admin Diagnostic)
router.get('/email-health', async (req, res) => {
  try {
    const health = await checkEmailServiceHealth();
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    return res.json({ success: true, health });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// 9. Get Single Invitation Details (Admin)
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid invitation ID.' });
    }

    const invitation = await RegistrationToken.findOne(buildInvitationTenantFilter(req, id));
    if (!invitation) {
      return res.status(404).json({ success: false, message: 'Invitation not found.' });
    }

    const registrationLink = buildRegistrationLink(req, invitation.token);
    return res.json({
      success: true,
      invitation,
      registrationLink
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
