import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { CreditCard, Calendar, ShieldAlert, CheckCircle, FileText, Download } from 'lucide-react';
import InvoiceModal from '../../components/subscription/InvoiceModal';

const Subscription = () => {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const [companyDetails, setCompanyDetails] = useState(null);
  const [history, setHistory] = useState([]);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [requesting, setRequesting] = useState(false);

  const getApiBase = () => {
    const raw = import.meta.env.VITE_API_URL || (window.location.hostname === 'localhost' ? 'http://localhost:5000' : 'https://zone-monitor-jcym.onrender.com');
    return raw.replace(/\/api\/?$/, '');
  };

  const getHeaders = () => {
    const token = localStorage.getItem('token') || user?.token;
    return {
      ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
      ...(user?.companyId ? { 'X-Company-Id': user.companyId } : {}),
      ...(user?.id || user?._id ? { 'X-User-Id': user.id || user._id } : {}),
      ...(user?.role ? { 'X-User-Role': user.role } : {})
    };
  };

  useEffect(() => {
    fetchCompanyDetails();
  }, [user?.companyId, user?.subscription, user?.subscriptionExpiresAt]);

  useEffect(() => {
    const handleSubscriptionUpdated = () => {
      fetchCompanyDetails();
    };
    window.addEventListener('subscription-updated', handleSubscriptionUpdated);
    return () => window.removeEventListener('subscription-updated', handleSubscriptionUpdated);
  }, [user?.companyId]);

  const fetchCompanyDetails = async () => {
    const baseUrl = getApiBase();
    const headers = getHeaders();
    setHistoryLoading(true);
    setHistoryError('');

    try {
      const [compRes, histRes] = await Promise.all([
        fetch(`${baseUrl}/api/company/me`, { headers, cache: 'no-store' }),
        fetch(`${baseUrl}/api/payment/history`, { headers, cache: 'no-store' })
      ]);

      if (compRes.ok) {
        const data = await compRes.json();
        setCompanyDetails(data);
      }

      if (histRes.ok) {
        const histData = await histRes.json();
        const safeHist = Array.isArray(histData) ? histData : (Array.isArray(histData?.data) ? histData.data : []);
        const sortedHist = [...safeHist].sort(
          (a, b) => new Date(b.paymentDate || b.createdAt || 0).getTime() - new Date(a.paymentDate || a.createdAt || 0).getTime()
        );
        setHistory(sortedHist);
      } else {
        const errData = await histRes.json().catch(() => ({}));
        setHistoryError(errData.message || 'Unable to load subscription history.');
      }
    } catch (err) {
      console.error('Failed to fetch company details:', err);
      setHistoryError('Network error while loading subscription history.');
    } finally {
      setLoading(false);
      setHistoryLoading(false);
    }
  };

  const handleUpgradeRequest = () => {
    window.dispatchEvent(new CustomEvent('open-upgrade-modal'));
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#1E1B6E]"></div>
      </div>
    );
  }

  const isExpired = user?.isExpired || false;
  
  // Calculate remaining
  let remainingDays = 0;
  if (companyDetails?.expiryDate) {
    const expiry = new Date(companyDetails.expiryDate);
    const now = new Date();
    const diffTime = expiry - now;
    remainingDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  }

  return (
    <div className="max-w-4xl mx-auto py-8 px-4">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900 flex items-center gap-3">
          <CreditCard className="text-[#1E1B6E]" size={32} />
          Subscription Details
        </h1>
        <p className="text-gray-500 mt-2">Manage your company's plan and billing status.</p>
      </div>

      {isExpired && (
        <div className="mb-8 bg-red-50 border border-red-200 rounded-xl p-6 flex items-start gap-4 shadow-sm animate-in fade-in">
          <ShieldAlert className="text-red-600 shrink-0 mt-1" size={28} />
          <div>
            <h3 className="text-lg font-bold text-red-900">Your trial has expired.</h3>
            <p className="text-red-700 mt-1">
              Your access to the dashboard features has been restricted. Please contact the SaaS Administrator to activate a new subscription and restore full functionality.
            </p>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="bg-slate-50 px-6 py-4 border-b border-gray-100 flex justify-between items-center">
          <h2 className="text-lg font-semibold text-gray-800">Current Plan Overview</h2>
          <div className="flex gap-2">
            <span className={`px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider ${
              isExpired ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'
            }`}>
              {isExpired ? 'Expired' : 'Active'}
            </span>
            <span className="bg-blue-100 text-blue-700 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider">
              {companyDetails?.paymentStatus || 'Paid'}
            </span>
          </div>
        </div>
        
        <div className="p-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-8">
            <div className="space-y-6">
              <div>
                <p className="text-sm text-gray-500 mb-1">Company Name</p>
                <p className="font-semibold text-gray-900 text-lg">{companyDetails?.companyName || user?.companyName}</p>
              </div>
              <div>
                <p className="text-sm text-gray-500 mb-1">Current Plan</p>
                <div className="flex items-center gap-2">
                  <p className="font-bold text-[#1E1B6E] text-2xl">{companyDetails?.subscription || user?.subscription || 'N/A'}</p>
                  {!isExpired && <CheckCircle className="text-green-500" size={20} />}
                </div>
              </div>
            </div>
            
            <div className="space-y-6 bg-slate-50 p-6 rounded-xl border border-slate-100">
              <div className="flex items-center gap-3">
                <Calendar className="text-gray-400" size={20} />
                <div>
                  <p className="text-xs text-gray-500">Start Date</p>
                  <p className="font-medium text-gray-900">
                    {companyDetails?.createdAt ? new Date(companyDetails.createdAt).toLocaleDateString() : 'N/A'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Calendar className={`size-5 ${isExpired ? 'text-red-400' : 'text-gray-400'}`} />
                <div>
                  <p className="text-xs text-gray-500">Expiry Date</p>
                  <p className={`font-medium ${isExpired ? 'text-red-600' : 'text-gray-900'}`}>
                    {companyDetails?.expiryDate ? new Date(companyDetails.expiryDate).toLocaleDateString() : 'N/A'}
                  </p>
                </div>
              </div>
              
              <div className="pt-2 border-t border-slate-200">
                <p className="text-xs text-gray-500 mb-1">Status</p>
                {remainingDays > 0 ? (
                  <p className="font-medium text-gray-900">{remainingDays} Day{remainingDays !== 1 ? 's' : ''} Remaining</p>
                ) : remainingDays === 0 ? (
                  <p className="font-medium text-yellow-600">Expires Today</p>
                ) : (
                  <p className="font-bold text-red-600">Expired</p>
                )}
              </div>
            </div>
          </div>

          <div className="bg-slate-50 p-6 border-t border-gray-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <h3 className="text-sm font-semibold text-gray-800">Need to Renew or Upgrade?</h3>
              <p className="text-xs text-gray-500 mt-1">Contact the SaaS administrator to renew your billing cycle or adjust your plan tier.</p>
            </div>
            <button
              onClick={handleUpgradeRequest}
              disabled={requesting}
              className={`px-8 py-3 rounded-lg font-semibold transition-all shadow-sm flex items-center justify-center space-x-2 shrink-0 ${
                isExpired 
                  ? 'bg-red-600 hover:bg-red-700 text-white shadow-red-200' 
                  : 'bg-[#1E1B6E] hover:bg-opacity-95 text-white'
              } disabled:opacity-50`}
            >
              {requesting ? (
                <div className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <span>Renew Plan / Upgrade</span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Subscription History Table */}
      <div className="mt-8 bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="bg-slate-50 px-6 py-4 border-b border-gray-100">
          <h2 className="text-lg font-semibold text-gray-800">Subscription History</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-white border-b border-gray-100 text-xs font-bold text-gray-500 uppercase tracking-wider">
                <th className="px-6 py-4">Date</th>
                <th className="px-6 py-4">Plan</th>
                <th className="px-6 py-4">Amount</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4 text-right">Invoice Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {historyLoading ? (
                <tr>
                  <td colSpan="5" className="px-6 py-10 text-center text-gray-500 text-sm">
                    <div className="inline-flex items-center gap-2">
                      <div className="h-4 w-4 border-2 border-[#1E1B6E]/30 border-t-[#1E1B6E] rounded-full animate-spin" />
                      <span>Loading subscription history...</span>
                    </div>
                  </td>
                </tr>
              ) : historyError ? (
                <tr>
                  <td colSpan="5" className="px-6 py-10 text-center text-red-600 text-sm font-medium">
                    {historyError}
                  </td>
                </tr>
              ) : history.length === 0 ? (
                <tr>
                  <td colSpan="5" className="px-6 py-12 text-center text-gray-500 text-sm">
                    No billing history found.
                  </td>
                </tr>
              ) : (
                history.map((record) => {
                  const displayAmount = record.total ?? record.amount;
                  const recordStatus = record.status || 'Active';
                  const isPositive = ['Paid', 'Active', 'Approved'].includes(recordStatus);
                  const isPending = recordStatus === 'Pending';

                  return (
                    <tr key={record._id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="px-6 py-4 text-sm font-medium text-gray-900 whitespace-nowrap">
                        {record.paymentDate
                          ? new Date(record.paymentDate).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
                          : 'N/A'}
                      </td>
                      <td className="px-6 py-4">
                        <span className="text-sm font-bold text-[#1E1B6E] block">{record.plan}</span>
                        {record.recordType && (
                          <span className="text-xs text-gray-500">{record.recordType}</span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-sm font-medium text-gray-700 whitespace-nowrap">
                        {displayAmount !== null && displayAmount !== undefined
                          ? `₹${Number(displayAmount).toLocaleString('en-IN')}`
                          : 'Account Activation'}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold ${
                          isPositive
                            ? 'bg-green-100 text-green-700'
                            : isPending
                              ? 'bg-amber-100 text-amber-700'
                              : 'bg-red-100 text-red-700'
                        }`}>
                          {recordStatus}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right whitespace-nowrap">
                        <button 
                          type="button"
                          onClick={() => setSelectedInvoice(record)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#1E1B6E] hover:bg-indigo-50 rounded-lg transition-colors border border-indigo-100 cursor-pointer"
                        >
                          <FileText size={14} />
                          <span>{record.invoiceNo || 'View'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedInvoice && (
        <InvoiceModal invoice={selectedInvoice} onClose={() => setSelectedInvoice(null)} />
      )}
    </div>
  );
};

export default Subscription;
