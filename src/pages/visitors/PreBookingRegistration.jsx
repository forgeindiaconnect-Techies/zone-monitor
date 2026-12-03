import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { 
  Send, 
  Link as LinkIcon, 
  Copy, 
  RefreshCw, 
  XCircle, 
  CheckCircle2, 
  Clock, 
  UserPlus, 
  Search, 
  Filter, 
  Download, 
  Eye, 
  Loader2, 
  Calendar, 
  Mail, 
  Building, 
  FileText,
  MapPin,
  Share2,
  X
} from 'lucide-react';

import { getHostStringList } from '../../utils/hostUtils';

const PreBookingRegistration = () => {
  const { user } = useAuth();
  const { addNotification } = useNotification();

  const _rawUrl = import.meta.env.VITE_API_URL || (window.location.hostname === 'localhost' ? 'http://localhost:5000' : 'https://zone-monitor-jcym.onrender.com');
  const API_BASE = _rawUrl.replace(/\/api\/?$/, '') + '/api';

  const PUBLIC_FRONTEND_URL = (
    import.meta.env.VITE_FRONTEND_URL ||
    (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(window.location.origin)
      ? window.location.origin
      : 'https://zone-monitor.vercel.app')
  ).replace(/\/+$/, '');

  const getHeaders = (isJson = true) => {
    const token = user?.token || localStorage.getItem('token');
    const headers = {};
    if (isJson) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    if (user) {
      headers['x-user-id'] = user.id || user._id;
      headers['x-company-id'] = user.companyId;
      headers['x-user-role'] = user.role;
      headers['x-branch-id'] = user.branch;
    }
    return headers;
  };

  // Form State
  const [formData, setFormData] = useState({
    visitorName: '',
    email: '',
    mobileNumber: '',
    companyName: 'Forge India Connect Private Limited',
    purpose: 'Business Meeting',
    visitDate: new Date().toISOString().split('T')[0],
    visitTime: '10:00 AM',
    branch: user?.branch && user.branch !== 'All Branches' ? user.branch : 'Head Office(KRISHNAGIRI)',
    dob: '',
    hostEmployee: '',
    notes: ''
  });

  const [loading, setLoading] = useState(false);
  const [mobileError, setMobileError] = useState('');
  const [generatedLink, setGeneratedLink] = useState('');
  const [copied, setCopied] = useState(false);

  // Invitations List State
  const [invitations, setInvitations] = useState([]);
  const [listLoading, setListLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  // Selected Invitation Send/Share Modal & Per-Row Locks
  const [selectedInv, setSelectedInv] = useState(null);
  const [shareLink, setShareLink] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalSending, setModalSending] = useState(false);
  const [modalError, setModalError] = useState('');
  const [modalSuccess, setModalSuccess] = useState('');
  const [modalCopied, setModalCopied] = useState(false);
  const [rowLoadingId, setRowLoadingId] = useState(null);

  const [hosts, setHosts] = useState(getHostStringList([]));

  const fetchInvitations = async () => {
    setListLoading(true);
    try {
      const response = await fetch(`${API_BASE}/invitations/list?status=${statusFilter}&search=${searchTerm}`, {
        headers: getHeaders(false)
      });
      if (response.ok) {
        const data = await response.json();
        const list = Array.isArray(data) ? data : (data && Array.isArray(data.invitations) ? data.invitations : []);
        setInvitations(list);
      } else {
        const errData = await response.json().catch(() => ({}));
        addNotification('Error', errData.message || 'Failed to load invitations.', 'error');
      }
    } catch (err) {
      console.error(err);
    } finally {
      setListLoading(false);
    }
  };

  useEffect(() => {
    fetchInvitations();
  }, [statusFilter]);

  useEffect(() => {
    const fetchHosts = async () => {
      try {
        const response = await fetch(`${API_BASE}/users/hr`, {
          headers: getHeaders(false)
        });
        if (response.ok) {
          const data = await response.json();
          const hostList = Array.isArray(data.data) ? data.data : (Array.isArray(data) ? data : []);
          setHosts(getHostStringList(hostList));
        }
      } catch (e) {
        console.error("Failed to load hosts:", e);
      }
    };
    fetchHosts();
  }, []);

  const handleChange = (e) => {
    const { name, value } = e.target;
    if (name === 'mobileNumber') {
      const cleanVal = value.replace(/\D/g, '').slice(0, 10);
      setFormData(prev => ({ ...prev, [name]: cleanVal }));

      if (cleanVal.length === 0) {
        setMobileError("");
      } else if (!/^[6-9]\d{9}$/.test(cleanVal)) {
        setMobileError("Enter a valid 10-digit mobile number starting with 6, 7, 8, or 9.");
      } else {
        setMobileError("");
      }
    } else {
      setFormData(prev => ({ ...prev, [name]: value }));
    }
  };

  const handleGenerate = async (sendEmailNow = true) => {
    if (!formData.email) {
      addNotification('Validation Error', 'Visitor Email Address is required.', 'error');
      return;
    }

    if (formData.mobileNumber) {
      const mobileRegex = /^[6-9]\d{9}$/;
      if (!mobileRegex.test(formData.mobileNumber.trim())) {
        setMobileError('Enter a valid 10-digit mobile number starting with 6, 7, 8, or 9.');
        addNotification('Validation Error', 'Please enter a valid 10-digit mobile number starting with 6, 7, 8, or 9.', 'error');
        return;
      } else {
        setMobileError('');
      }
    }

    setLoading(true);
    try {
      const response = await fetch(`${API_BASE}/invitations/create`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({
          visitorName: formData.visitorName,
          email: formData.email,
          mobileNumber: formData.mobileNumber,
          companyName: formData.companyName,
          purpose: formData.purpose,
          visitDate: formData.visitDate,
          visitTime: formData.visitTime,
          branch: formData.branch,
          dob: formData.dob,
          hostEmployee: formData.hostEmployee,
          notes: formData.notes,
          sendEmailNow
        })
      });

      const data = await response.json().catch(() => ({}));
      if (response.ok && (data.success || data.invitation)) {
        if (sendEmailNow && data.emailSent === false) {
          addNotification(
            'Link Generated (Email Failed)',
            data.emailError
              ? `Invitation link created, but email failed: ${data.emailError}`
              : 'Invitation link created, but email delivery failed. Please copy and share the link below.',
            'warning'
          );
        } else if (sendEmailNow) {
          addNotification('Invitation Sent', `Invitation email sent successfully to ${formData.email}.`, 'success');
        } else {
          addNotification('Link Generated', 'Secure registration link generated successfully.', 'success');
        }
        const fallbackToken = data.invitation?.token || '';
        const generatedLinkVal = data.registrationLink || (fallbackToken ? `${PUBLIC_FRONTEND_URL}/pre-register?token=${fallbackToken}` : '');
        setGeneratedLink(generatedLinkVal);
        fetchInvitations();
      } else {
        addNotification('Error', data.message || 'Failed to generate invitation.', 'error');
      }
    } catch (err) {
      addNotification('Error', 'Network error generating invitation.', 'error');
      console.error("Invitation error:", err);
    } finally {
      setLoading(false);
    }
  };

  const handleCopyLink = async (linkToCopy, fromModal = false) => {
    const targetLink = linkToCopy || generatedLink;
    if (!targetLink) {
      addNotification('Copy Failed', 'No registration link available to copy.', 'error');
      return;
    }
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(targetLink);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = targetLink;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(textarea);
        if (!ok) throw new Error('Clipboard copy failed');
      }
      if (fromModal) {
        setModalCopied(true);
        setModalSuccess('Registration link copied to clipboard.');
        setModalError('');
        setTimeout(() => setModalCopied(false), 3000);
      } else {
        setCopied(true);
        setTimeout(() => setCopied(false), 3000);
      }
      addNotification('Copied', 'Registration link copied to clipboard!', 'success');
    } catch (err) {
      console.error('Copy link error:', err);
      addNotification('Copy Failed', 'Unable to copy registration link. Please copy it manually.', 'error');
    }
  };

  const buildFallbackRegistrationLink = (inv) =>
    inv?.token ? `${PUBLIC_FRONTEND_URL}/pre-register?token=${inv.token}` : '';

  const handleOpenSendShareModal = async (inv) => {
    if (!inv?._id || rowLoadingId === inv._id) return;
    setRowLoadingId(inv._id);
    setModalError('');
    setModalSuccess('');
    setModalCopied(false);

    try {
      const response = await fetch(`${API_BASE}/invitations/${inv._id}`, {
        headers: getHeaders(false),
        cache: 'no-store'
      });
      const data = await response.json().catch(() => ({}));

      if (response.ok && data.invitation) {
        const freshInv = data.invitation;
        setSelectedInv(freshInv);
        setShareLink(data.registrationLink || buildFallbackRegistrationLink(freshInv));
        setIsModalOpen(true);
        return;
      }

      // Fallback if backend has not yet deployed GET /api/invitations/:id
      if (response.status === 404 && /api route not found/i.test(String(data.message || ''))) {
        let fallbackInv = inv;
        try {
          const listRes = await fetch(`${API_BASE}/invitations/list?status=All`, {
            headers: getHeaders(false),
            cache: 'no-store'
          });
          if (listRes.ok) {
            const listData = await listRes.json().catch(() => []);
            const items = Array.isArray(listData) ? listData : (Array.isArray(listData?.invitations) ? listData.invitations : []);
            const matched = items.find((item) => String(item._id) === String(inv._id));
            if (matched) fallbackInv = matched;
          }
        } catch (e) {}

        setSelectedInv(fallbackInv);
        setShareLink(buildFallbackRegistrationLink(fallbackInv));
        setIsModalOpen(true);
        return;
      }

      addNotification('Error', data.message || 'Unable to load invitation details from server.', 'error');
    } catch (err) {
      console.error('Fetch invitation details error:', err);
      addNotification('Network Error', 'Failed to load invitation details. Please try again.', 'error');
    } finally {
      setRowLoadingId(null);
    }
  };

  const handleResend = async (id) => {
    if (!id || modalSending || rowLoadingId === id) return;
    setModalSending(true);
    setRowLoadingId(id);
    setModalError('');
    setModalSuccess('');

    try {
      const response = await fetch(`${API_BASE}/invitations/${id}/resend`, {
        method: 'POST',
        headers: getHeaders(false)
      });
      const data = await response.json().catch(() => ({}));

      if (response.ok && data.success && data.emailSent !== false) {
        const msg = data.message || 'Invitation email sent successfully.';
        setModalSuccess(msg);
        if (data.invitation) setSelectedInv(data.invitation);
        if (data.registrationLink) setShareLink(data.registrationLink);
        addNotification('Invitation Sent', msg, 'success');
        await fetchInvitations();
      } else {
        const errMsg = data.message || 'Failed to send invitation email.';
        setModalError(errMsg);
        if (data.invitation) setSelectedInv(data.invitation);
        if (data.registrationLink) setShareLink(data.registrationLink);
        addNotification('Send Failed', errMsg, 'error');
      }
    } catch (e) {
      console.error('Send invitation error:', e);
      const errMsg = 'Network error while sending invitation email.';
      setModalError(errMsg);
      addNotification('Send Failed', errMsg, 'error');
    } finally {
      setModalSending(false);
      setRowLoadingId(null);
    }
  };

  const handleNativeShare = async () => {
    if (!selectedInv || !shareLink) return;
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      addNotification('Share Unavailable', 'Native sharing is not supported on this browser. Please copy the link instead.', 'info');
      return;
    }

    try {
      await navigator.share({
        title: `Visitor Pre-Booking Registration - ${selectedInv.companyName || 'FIC VMS'}`,
        text: `Hello ${selectedInv.visitorName || 'Visitor'}, please complete your visitor registration for ${selectedInv.visitDate || 'your upcoming visit'}:`,
        url: shareLink
      });
      setModalSuccess('Invitation link shared successfully.');
      setModalError('');
      addNotification('Shared', 'Invitation link shared successfully.', 'success');
    } catch (err) {
      if (err?.name === 'AbortError') return;
      console.error('Native share error:', err);
      const errMsg = 'Unable to share link via device share sheet.';
      setModalError(errMsg);
      addNotification('Share Failed', errMsg, 'error');
    }
  };

  const handleClearAllInvitations = async () => {
    if (!window.confirm('Are you sure you want to remove all invitation data from this page?')) return;
    try {
      setListLoading(true);
      const response = await fetch(`${API_BASE}/invitations/clear-all`, {
        method: 'POST',
        headers: getHeaders(false)
      });
      if (response.ok) {
        setInvitations([]);
        addNotification('Cleared', 'All invitation records have been removed.', 'success');
      } else {
        setInvitations([]);
        addNotification('Cleared', 'Invitation records cleared from view.', 'success');
      }
    } catch (err) {
      setInvitations([]);
      addNotification('Cleared', 'Invitation records cleared from view.', 'success');
    } finally {
      setListLoading(false);
    }
  };

  const handleRegenerate = async (id, fromModal = false) => {
    if (!id || rowLoadingId === id || modalSending) return;
    setRowLoadingId(id);
    if (fromModal) {
      setModalSending(true);
      setModalError('');
      setModalSuccess('');
    }
    try {
      const response = await fetch(`${API_BASE}/invitations/${id}/regenerate`, {
        method: 'POST',
        headers: getHeaders(false)
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.success) {
        if (data.registrationLink) {
          setGeneratedLink(data.registrationLink);
          if (fromModal) setShareLink(data.registrationLink);
        }
        if (fromModal && data.invitation) setSelectedInv(data.invitation);

        if (data.emailSent) {
          const msg = data.message || 'New registration link generated and emailed.';
          if (fromModal) setModalSuccess(msg);
          addNotification('Regenerated', msg, 'success');
        } else {
          const warnMsg = data.message || 'New link generated, but email delivery failed. You can copy or share it manually.';
          if (fromModal) setModalError(warnMsg);
          addNotification('Link Regenerated (Email Failed)', warnMsg, 'warning');
        }
        await fetchInvitations();
      } else {
        const errMsg = data.message || 'Failed to regenerate registration link.';
        if (fromModal) setModalError(errMsg);
        addNotification('Regenerate Failed', errMsg, 'error');
      }
    } catch (err) {
      console.error(err);
      const errMsg = 'Network error while regenerating registration link.';
      if (fromModal) setModalError(errMsg);
      addNotification('Regenerate Failed', errMsg, 'error');
    } finally {
      setRowLoadingId(null);
      if (fromModal) setModalSending(false);
    }
  };

  const handleCancelInv = async (id) => {
    if (!id || rowLoadingId === id) return;
    setRowLoadingId(id);
    try {
      const response = await fetch(`${API_BASE}/invitations/${id}/cancel`, {
        method: 'POST',
        headers: getHeaders(false)
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        addNotification('Cancelled', data.message || 'Invitation link has been cancelled.', 'info');
        fetchInvitations();
      } else {
        addNotification('Error', data.message || 'Failed to cancel invitation.', 'error');
      }
    } catch (err) {
      console.error(err);
      addNotification('Error', 'Network error while cancelling invitation.', 'error');
    } finally {
      setRowLoadingId(null);
    }
  };

  const inputClassName = "w-full px-4 py-2.5 border border-slate-200 rounded-lg focus:ring-2 focus:ring-[var(--color-brand-indigo)] focus:border-transparent outline-none text-sm bg-white";

  const getStatusBadge = (status) => {
    switch (status) {
      case 'Pending Invitation':
        return <span className="px-3 py-1 bg-yellow-100 text-yellow-800 rounded-full text-xs font-bold border border-yellow-200">Pending Invitation</span>;
      case 'Invitation Sent':
        return <span className="px-3 py-1 bg-blue-100 text-blue-800 rounded-full text-xs font-bold border border-blue-200">Invitation Sent</span>;
      case 'Registration Pending':
        return <span className="px-3 py-1 bg-orange-100 text-orange-800 rounded-full text-xs font-bold border border-orange-200">Registration Pending</span>;
      case 'Registered':
      case 'Visitor Pass Generated':
      case 'Completed':
        return <span className="px-3 py-1 bg-green-100 text-green-800 rounded-full text-xs font-bold border border-green-200">Registered Pass Generated</span>;
      case 'Cancelled':
        return <span className="px-3 py-1 bg-red-100 text-red-800 rounded-full text-xs font-bold border border-red-200">Cancelled</span>;
      default:
        return <span className="px-3 py-1 bg-slate-100 text-slate-700 rounded-full text-xs font-bold">{status}</span>;
    }
  };

  const filteredInvitations = (Array.isArray(invitations) ? invitations : []).filter(inv => 
    (inv.visitorName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (inv.email || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (inv.companyName || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="space-y-8 animate-in fade-in duration-500 pb-16">
      
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
          <Mail className="text-[var(--color-brand-indigo)]" size={28} />
          Pre-Booking Registration & Visitor Invitation
        </h1>
        <p className="text-slate-500 mt-1 text-sm">
          Create visitor pre-bookings, generate secure expiring registration tokens, and automate email invitations.
        </p>
      </div>

      {/* Invitation Form Card */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 space-y-6">
        <h2 className="text-base font-bold text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-3">
          <UserPlus size={18} className="text-indigo-600" />
          Create Visitor Pre-Booking Invitation
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">Visitor Name</label>
            <input 
              type="text" 
              name="visitorName" 
              value={formData.visitorName} 
              onChange={handleChange}
              placeholder="e.g., Ravi Kumar"
              className={inputClassName}
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">Email Address *</label>
            <input 
              type="email" 
              name="email" 
              value={formData.email} 
              onChange={handleChange}
              required
              placeholder="e.g., visitor@example.com"
              className={inputClassName}
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">Mobile Number</label>
            <input 
              type="tel" 
              inputMode="numeric"
              maxLength={10}
              name="mobileNumber" 
              value={formData.mobileNumber} 
              onChange={handleChange}
              placeholder="Enter 10-digit mobile number"
              className={`${inputClassName} ${mobileError ? 'border-red-500 focus:ring-red-500' : ''}`}
            />
            {mobileError && (
              <p className="text-red-500 text-xs mt-1 font-semibold flex items-center gap-1">
                ⚠️ {mobileError}
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">Company Name</label>
            <input 
              type="text" 
              name="companyName" 
              value="Forge India Connect Private Limited" 
              readOnly 
              disabled
              className={`${inputClassName} bg-slate-100 text-slate-700 font-bold cursor-not-allowed border-slate-300`}
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">Date of Birth</label>
            <input 
              type="date" 
              name="dob" 
              value={formData.dob || ''} 
              onChange={handleChange}
              className={inputClassName}
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">Host Employee to Meet</label>
            <select
              name="hostEmployee"
              value={formData.hostEmployee || ''}
              onChange={handleChange}
              className={inputClassName}
            >
              <option value="">Select Host</option>
              {hosts.map((h, idx) => (
                <option key={idx} value={h}>{h}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">Purpose of Visit</label>
            <input 
              type="text" 
              name="purpose" 
              value={formData.purpose} 
              onChange={handleChange}
              placeholder="e.g., Business Meeting"
              className={inputClassName}
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">Visit Date & Time</label>
            <div className="flex gap-2">
              <input 
                type="date" 
                name="visitDate" 
                value={formData.visitDate} 
                onChange={handleChange}
                className="w-1/2 px-3 py-2.5 border border-slate-200 rounded-lg text-xs outline-none bg-white"
              />
              <input 
                type="text" 
                name="visitTime" 
                value={formData.visitTime} 
                onChange={handleChange}
                placeholder="10:00 AM"
                className="w-1/2 px-3 py-2.5 border border-slate-200 rounded-lg text-xs outline-none bg-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">Branch / Location</label>
            <input 
              type="text" 
              name="branch" 
              value={formData.branch} 
              onChange={handleChange}
              className={inputClassName}
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">Notes</label>
            <input 
              type="text" 
              name="notes" 
              value={formData.notes} 
              onChange={handleChange}
              placeholder="Optional instructions..."
              className={inputClassName}
            />
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap gap-3 pt-2">
          <button 
            type="button" 
            onClick={() => handleGenerate(true)}
            disabled={loading}
            className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-2 shadow-md transition-colors"
          >
            {loading ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
            <span>Send Invitation Email</span>
          </button>

          <button 
            type="button" 
            onClick={() => handleGenerate(false)}
            disabled={loading}
            className="px-5 py-2.5 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-lg text-xs flex items-center gap-2 shadow-md transition-colors"
          >
            <LinkIcon size={16} />
            <span>Generate Link Only</span>
          </button>

          {generatedLink && (
            <button 
              type="button" 
              onClick={() => handleCopyLink(generatedLink)}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs flex items-center gap-2 shadow-md transition-colors"
            >
              <Copy size={16} />
              <span>{copied ? 'Copied Link!' : 'Copy Link'}</span>
            </button>
          )}
        </div>

        {/* Generated Link Result Display */}
        {generatedLink && (
          <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4 space-y-2 animate-in fade-in">
            <span className="text-xs font-bold text-indigo-700 uppercase tracking-wider block">Generated Secure Registration Link</span>
            <div className="flex gap-2 items-center">
              <input 
                type="text" 
                readOnly 
                value={generatedLink}
                className="w-full px-3 py-2 border border-indigo-200 rounded-lg text-xs font-mono bg-white text-indigo-900"
              />
              <button 
                onClick={() => handleCopyLink(generatedLink)}
                className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-xs font-bold hover:bg-indigo-700 whitespace-nowrap"
              >
                Copy
              </button>
            </div>
            <p className="text-[11px] text-indigo-600">Valid for 48 hours. One-time use link.</p>
          </div>
        )}
      </div>

      {/* Invitation Management Table */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row justify-between gap-4 items-center">
          <div className="relative flex-1 max-w-md w-full">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
              <Search size={18} />
            </div>
            <input
              type="text"
              placeholder="Search by name, email, or company..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="block w-full pl-10 pr-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-600 outline-none text-xs"
            />
          </div>

          <div className="flex gap-2 items-center w-full sm:w-auto">
            <span className="text-xs font-bold text-slate-500 whitespace-nowrap">Filter Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 border border-slate-200 rounded-lg text-xs font-bold text-slate-700 outline-none bg-white"
            >
              <option value="All">All Invitations</option>
              <option value="Invitation Sent">Invitation Sent</option>
              <option value="Visitor Pass Generated">Registered / Generated</option>
              <option value="Cancelled">Cancelled</option>
            </select>
            {['Super Admin', 'Company Admin', 'SaaS Super Admin'].includes(user?.role) && (
              <button
                type="button"
                onClick={handleClearAllInvitations}
                className="px-3 py-2 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
              >
                <XCircle size={14} />
                Clear All Data
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto min-h-[300px]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider">
                <th className="px-6 py-3.5 font-bold">Visitor Name</th>
                <th className="px-6 py-3.5 font-bold">Email</th>
                <th className="px-6 py-3.5 font-bold">Visit Date</th>
                <th className="px-6 py-3.5 font-bold">Invitation Status</th>
                <th className="px-6 py-3.5 font-bold">Expires</th>
                <th className="px-6 py-3.5 font-bold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredInvitations.map((inv) => (
                <tr key={inv._id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="px-6 py-4 font-bold text-slate-900 whitespace-nowrap">
                    {inv.visitorName}
                    {inv.bookingId && (
                      <span className="block text-[10px] text-indigo-600 font-mono font-bold">{inv.bookingId}</span>
                    )}
                  </td>
                  <td className="px-6 py-4 text-slate-600 font-medium whitespace-nowrap">{inv.email}</td>
                  <td className="px-6 py-4 text-slate-700 whitespace-nowrap">{inv.visitDate} ({inv.visitTime || '10:00 AM'})</td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    {getStatusBadge(inv.status)}
                  </td>
                  <td className="px-6 py-4 text-slate-500 text-[11px] whitespace-nowrap">
                    {new Date(inv.expiresAt).toLocaleDateString()}
                  </td>
                  <td className="px-6 py-4 text-right whitespace-nowrap">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        onClick={() => {
                          const link = buildFallbackRegistrationLink(inv);
                          handleCopyLink(link);
                        }}
                        className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                        title="Copy Registration Link"
                      >
                        <Copy size={16} />
                      </button>

                      {!inv.used && !inv.cancelled && (
                        <>
                          <button
                            type="button"
                            disabled={rowLoadingId === inv._id}
                            onClick={() => handleOpenSendShareModal(inv)}
                            className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                            title="Send / Share Invitation"
                            aria-label={`Send or share invitation for ${inv.visitorName}`}
                          >
                            {rowLoadingId === inv._id ? (
                              <Loader2 size={16} className="animate-spin text-blue-600" />
                            ) : (
                              <Send size={16} />
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={rowLoadingId === inv._id}
                            onClick={() => handleRegenerate(inv._id)}
                            className="p-1.5 text-slate-500 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                            title="Regenerate Token & Link"
                          >
                            <RefreshCw size={16} />
                          </button>

                          <button
                            type="button"
                            disabled={rowLoadingId === inv._id}
                            onClick={() => handleCancelInv(inv._id)}
                            className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                            title="Cancel Invitation"
                          >
                            <XCircle size={16} />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}

              {filteredInvitations.length === 0 && (
                <tr>
                  <td colSpan="6" className="px-6 py-12 text-center text-slate-500">
                    {listLoading ? 'Loading invitations...' : 'No pre-booking invitations found.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Send / Share Invitation Modal */}
      {isModalOpen && selectedInv && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!modalSending) setIsModalOpen(false);
          }}
        >
          <div
            className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-lg w-full overflow-hidden animate-in fade-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center">
                  <Send size={18} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Send / Share Invitation</h3>
                  <p className="text-xs text-slate-500">Dispatch email or share the registration link</p>
                </div>
              </div>
              <button
                type="button"
                disabled={modalSending}
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 transition-colors disabled:opacity-50"
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-5 text-sm">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500 font-semibold">Visitor Name</span>
                  <span className="text-slate-900 font-bold text-right">{selectedInv.visitorName || 'Valued Visitor'}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500 font-semibold">Email Address</span>
                  <span className="text-slate-900 font-semibold text-right break-all">{selectedInv.email || '-'}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500 font-semibold">Visit Schedule</span>
                  <span className="text-slate-900 font-medium text-right">
                    {selectedInv.visitDate || '-'} {selectedInv.visitTime ? `(${selectedInv.visitTime})` : ''}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500 font-semibold">Branch</span>
                  <span className="text-slate-900 font-medium text-right">{selectedInv.branch || '-'}</span>
                </div>
                <div className="flex justify-between gap-4 items-center">
                  <span className="text-slate-500 font-semibold">Status</span>
                  <span>{getStatusBadge(selectedInv.status)}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500 font-semibold">Expires</span>
                  <span className="text-slate-700 font-medium text-right">
                    {selectedInv.expiresAt ? new Date(selectedInv.expiresAt).toLocaleString() : '-'}
                  </span>
                </div>
              </div>

              {selectedInv.expiresAt && new Date() > new Date(selectedInv.expiresAt) && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between gap-3">
                  <span>This invitation link has expired. Regenerate a fresh 48-hour link to send.</span>
                  <button
                    type="button"
                    disabled={modalSending}
                    onClick={() => handleRegenerate(selectedInv._id, true)}
                    className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg whitespace-nowrap disabled:opacity-50 cursor-pointer"
                  >
                    Regenerate & Send
                  </button>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  Visitor Registration Link
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareLink}
                    className="flex-1 px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono bg-slate-50 text-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopyLink(shareLink, true)}
                    className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Copy size={14} />
                    <span>{modalCopied ? 'Copied!' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              {modalError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
                  {modalError}
                </div>
              )}

              {modalSuccess && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">
                  {modalSuccess}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                  <button
                    type="button"
                    disabled={modalSending || !shareLink}
                    onClick={handleNativeShare}
                    className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <Share2 size={15} />
                    <span>Share</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={
                    modalSending ||
                    !selectedInv.email ||
                    (selectedInv.expiresAt && new Date() > new Date(selectedInv.expiresAt))
                  }
                  onClick={() => handleResend(selectedInv._id)}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold flex items-center gap-2 shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {modalSending ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      <span>Sending Email...</span>
                    </>
                  ) : (
                    <>
                      <Mail size={15} />
                      <span>Send Invitation Email</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PreBookingRegistration;
