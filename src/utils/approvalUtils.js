/**
 * Shared normalization and predicate helpers for booking approval state.
 */

const PENDING_STATUSES = new Set(['PENDING', 'PENDING APPROVAL', 'PENDING_APPROVAL']);
const TERMINAL_DECISIONS = new Set(['APPROVED', 'REJECTED']);

/**
 * Normalizes backend booking status values while reconciling approvalStatus
 * if a record's primary status has not caught up yet.
 */
export const normalizeRecordStatus = (rawStatus, rawApprovalStatus) => {
  const trimmed = String(rawStatus || '').trim();
  const upperStatus = trimmed.toUpperCase();
  const upperApproval = String(rawApprovalStatus || '').trim().toUpperCase();

  if (upperStatus === 'APPROVED' || (PENDING_STATUSES.has(upperStatus) && upperApproval === 'APPROVED')) {
    return 'Approved';
  }
  if (upperStatus === 'REJECTED' || (PENDING_STATUSES.has(upperStatus) && upperApproval === 'REJECTED')) {
    return 'Rejected';
  }
  if (PENDING_STATUSES.has(upperStatus)) {
    return 'Pending';
  }
  return trimmed;
};

/**
 * Returns true only for registered bookings currently awaiting approval (status PENDING).
 * Excludes unregistered invitations, APPROVED, REJECTED, CHECKED_IN, CHECKED_OUT, etc.
 */
export const isPendingApproval = (record) => {
  if (!record || record.isInvitation) return false;
  const upperStatus = String(record.status || '').trim().toUpperCase();
  const upperApproval = String(record.approvalStatus || '').trim().toUpperCase();
  return PENDING_STATUSES.has(upperStatus) && !TERMINAL_DECISIONS.has(upperApproval);
};
