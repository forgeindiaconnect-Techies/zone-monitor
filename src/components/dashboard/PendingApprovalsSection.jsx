import React from 'react';
import { Clock } from 'lucide-react';

/**
 * Displays the Action Required Pending Approvals section with live count
 * (always visible to authorized approvers, showing 0 when none are pending).
 */
const PendingApprovalsSection = ({
  pendingList = [],
  processingIds = {},
  onApprove,
  onReject,
  showBranchColumn = true,
  title = 'Action Required: Pending Approvals',
}) => {
  const safeList = Array.isArray(pendingList) ? pendingList : [];
  const pendingCount = safeList.length;

  return (
    <div className="bg-orange-50 border border-orange-200 rounded-xl p-6 shadow-sm mb-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <Clock className="text-orange-600 shrink-0" size={24} />
          <h2 className="text-lg font-bold text-orange-900">
            {title} ({pendingCount})
          </h2>
        </div>
        <span
          aria-label={`Pending approvals count: ${pendingCount}`}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-orange-100 text-orange-900 border border-orange-200"
        >
          <span>Pending</span>
          <span className="inline-flex items-center justify-center min-w-[1.5rem] px-1.5 py-0.5 rounded-full bg-orange-600 text-white">
            {pendingCount}
          </span>
        </span>
      </div>

      {pendingCount === 0 ? (
        <div className="bg-white rounded-lg px-4 py-4 text-sm font-medium text-orange-900/75 border border-orange-100">
          No pending bookings requiring approval.
        </div>
      ) : (
        <div className="overflow-x-auto pb-2">
          <table className="w-full text-left bg-white rounded-lg overflow-hidden shadow-sm min-w-max">
            <thead className="bg-orange-100/50">
              <tr className="text-orange-800 text-xs uppercase tracking-wider">
                <th className="px-4 py-3 font-semibold">Visitor</th>
                <th className="px-4 py-3 font-semibold">Host</th>
                {showBranchColumn && <th className="px-4 py-3 font-semibold">Branch</th>}
                <th className="px-4 py-3 font-semibold">Purpose</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-orange-100">
              {safeList.map((v) => {
                const itemId = String(v._id || v.id);
                const busyAction = processingIds[itemId];
                return (
                  <tr key={itemId}>
                    <td className="px-4 py-3 font-medium text-gray-900">{v.visitorName}</td>
                    <td className="px-4 py-3 text-sm text-gray-600">{v.hostName}</td>
                    {showBranchColumn && (
                      <td className="px-4 py-3 text-sm text-gray-600">{v.branch}</td>
                    )}
                    <td className="px-4 py-3 text-sm text-gray-600">{v.purpose}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => onApprove(v)}
                        className="px-3 py-1.5 bg-green-600 text-white text-xs font-bold rounded-lg hover:bg-green-700 mr-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                      >
                        {busyAction === 'Approved' ? 'Approving...' : 'Approve'}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => onReject(v)}
                        className="px-3 py-1.5 bg-red-600 text-white text-xs font-bold rounded-lg hover:bg-red-700 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                      >
                        {busyAction === 'Rejected' ? 'Rejecting...' : 'Reject'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default PendingApprovalsSection;
