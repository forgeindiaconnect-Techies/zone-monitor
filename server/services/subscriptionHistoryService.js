const Company = require('../models/Company');
const Payment = require('../models/Payment');
const UpgradeRequest = require('../models/UpgradeRequest');

const escapeRegExp = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const sameDay = (a, b) => {
  if (!a || !b) return false;
  const da = new Date(a);
  const db = new Date(b);
  if (isNaN(da.getTime()) || isNaN(db.getTime())) return false;
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
};

const computeDurationDays = (start, end) => {
  if (!start || !end) return 0;
  const s = new Date(start);
  const e = new Date(end);
  if (isNaN(s.getTime()) || isNaN(e.getTime())) return 0;
  return Math.max(1, Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)));
};

/**
 * Retrieves real subscription activation, renewal, upgrade, and billing history
 * strictly scoped to the authenticated company tenant.
 */
const getCompanySubscriptionHistory = async ({ companyId, userRole }) => {
  const normalizedCode = String(companyId || '').trim().toUpperCase();
  if (!normalizedCode) {
    return [];
  }

  if (normalizedCode === 'SYSTEM' && userRole === 'SaaS Super Admin') {
    const payments = await Payment.find({ status: { $ne: 'Created' } }).sort({ paymentDate: -1 }).lean();
    return payments;
  }

  const companyRegex = new RegExp(`^${escapeRegExp(normalizedCode)}$`, 'i');

  const [company, rawPayments, approvedUpgrades] = await Promise.all([
    Company.findOne({ code: companyRegex }).lean(),
    Payment.find({
      companyId: companyRegex,
      $or: [
        { status: { $ne: 'Created' } },
        { paymentId: { $exists: true, $nin: [null, ''] } }
      ]
    })
      .sort({ paymentDate: -1 })
      .lean(),
    UpgradeRequest.find({
      companyId: companyRegex,
      status: 'Approved'
    })
      .sort({ createdAt: -1 })
      .lean()
  ]);

  const records = rawPayments.map((p) => ({
    ...p,
    recordType: p.recordType || 'Billing Transaction',
    source: 'Payment'
  }));

  const hasMatchingRecord = (plan, dateVal, expiryVal) =>
    records.some((rec) => {
      if (String(rec.plan || '').toLowerCase() !== String(plan || '').toLowerCase()) {
        return false;
      }
      if (dateVal && sameDay(rec.paymentDate, dateVal)) return true;
      if (expiryVal && rec.expiryDate && sameDay(rec.expiryDate, expiryVal)) return true;
      return false;
    });

  // Include approved upgrade requests that do not already have a Payment row
  for (const upg of approvedUpgrades) {
    const upgDate = upg.updatedAt || upg.createdAt;
    if (!hasMatchingRecord(upg.requestedPlan, upgDate, null)) {
      const baseAmount = typeof upg.amount === 'number' ? upg.amount : null;
      const gstAmount = baseAmount !== null ? Math.round(baseAmount * 0.18) : null;
      records.push({
        _id: `upgrade-req-${upg._id}`,
        companyId: upg.companyId,
        companyName: upg.companyName || company?.name || normalizedCode,
        plan: upg.requestedPlan,
        amount: baseAmount,
        gst: gstAmount,
        total: baseAmount !== null && gstAmount !== null ? baseAmount + gstAmount : baseAmount,
        paymentDate: upgDate,
        expiryDate: null,
        durationDays: upg.durationDays || 30,
        status: 'Approved',
        invoiceNo: null,
        processedBy: upg.processedBy || 'SaaS Admin',
        recordType: 'Plan Upgrade',
        source: 'UpgradeRequest'
      });
    }
  }

  // Include upgrade/renewal history entries stored on the Company document
  if (company && Array.isArray(company.upgradeHistory)) {
    company.upgradeHistory.forEach((entry, idx) => {
      const entryDate = entry.startDate || entry.date;
      if (!entry?.plan) return;
      if (!hasMatchingRecord(entry.plan, entryDate, entry.endDate)) {
        records.push({
          _id: entry._id ? `comp-hist-${entry._id}` : `comp-hist-${company._id}-${idx}`,
          companyId: company.code,
          companyName: company.name,
          plan: entry.plan,
          amount: null,
          gst: null,
          total: null,
          paymentDate: entryDate || company.createdAt,
          expiryDate: entry.endDate || company.subscriptionExpiresAt,
          durationDays: computeDurationDays(entryDate || company.createdAt, entry.endDate || company.subscriptionExpiresAt),
          status:
            entry.endDate && new Date(entry.endDate) <= new Date()
              ? 'Expired'
              : 'Active',
          invoiceNo: null,
          processedBy: entry.updatedBy || 'Administrator',
          recordType: 'Plan Change',
          source: 'CompanyHistory'
        });
      }
    });
  }

  // Ensure the company's current/initial database activation record is represented if not already logged
  if (company && company.subscription) {
    const activationDate = company.createdAt || new Date();
    const alreadyRepresented = hasMatchingRecord(
      company.subscription,
      activationDate,
      company.subscriptionExpiresAt
    );

    if (!alreadyRepresented) {
      const isExpired =
        company.status === 'Expired' ||
        (company.subscriptionExpiresAt && new Date(company.subscriptionExpiresAt) <= new Date());

      records.push({
        _id: `comp-active-${company._id}`,
        companyId: company.code,
        companyName: company.name,
        plan: company.subscription,
        amount: null,
        gst: null,
        total: null,
        paymentDate: activationDate,
        expiryDate: company.subscriptionExpiresAt,
        durationDays: computeDurationDays(activationDate, company.subscriptionExpiresAt),
        status: isExpired ? 'Expired' : (company.status || 'Active'),
        invoiceNo: null,
        processedBy: 'Account Activation',
        recordType: 'Subscription Activation',
        source: 'Company'
      });
    }
  }

  records.sort((a, b) => new Date(b.paymentDate || 0).getTime() - new Date(a.paymentDate || 0).getTime());
  return records;
};

module.exports = {
  getCompanySubscriptionHistory
};
