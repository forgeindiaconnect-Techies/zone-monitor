import React, { createContext, useState, useContext, useEffect } from 'react';
import { useBranch } from './BranchContext';
import { useNotification } from './NotificationContext';
import { useAuth } from './AuthContext';
import { isBranchMatch } from '../utils/branchUtils';
import { normalizeRecordStatus } from '../utils/approvalUtils';

const VisitorContext = createContext(null);
const rawBase = (import.meta.env.VITE_API_URL || (window.location.hostname === 'localhost' ? 'http://localhost:5000' : 'https://zone-monitor.onrender.com')).replace(/\/api\/?$/, '');
const API_URL = `${rawBase}/api/visitors`;
const PREBOOKINGS_API_URL = `${rawBase}/api/prebookings`;

export const VisitorProvider = ({ children }) => {
  const { activeBranch } = useBranch();
  const { addNotification } = useNotification();
  const { user: currentUser } = useAuth();

  const getHeaders = (isJson = true) => {
    const token = currentUser?.token || localStorage.getItem('token');
    const headers = {};
    if (isJson) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    if (currentUser) {
      headers['x-user-id'] = currentUser.id || currentUser._id;
      headers['x-company-id'] = currentUser.companyId;
      headers['x-user-role'] = currentUser.role;
      headers['x-branch-id'] = currentUser.branch;
    }
    return headers;
  };
  
  const [allVisitors, setVisitors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [networkIp, setNetworkIp] = useState(window.location.hostname);
  const allVisitorsRef = React.useRef([]);
  const fetchSeqRef = React.useRef(0);
  const mutationSeqRef = React.useRef(0);
  const inFlightStatusUpdatesRef = React.useRef(new Set());

  const applyVisitorsState = (updater) => {
    setVisitors((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      allVisitorsRef.current = next;
      return next;
    });
  };

  useEffect(() => {
    // Fetch network IP for mobile QR code scanning
    fetch(`${import.meta.env.VITE_API_URL || (window.location.hostname === 'localhost' ? 'http://localhost:5000' : 'https://zone-monitor.onrender.com')}/api/network-ip`)
      .then(res => res.json())
      .then(data => {
        if (data && data.ip) {
          setNetworkIp(data.ip);
        }
      })
      .catch(console.error);
  }, []);

  // Clear visitors explicitly if company changes (prevent cross-tenant leakage)
  const currentCompanyRef = React.useRef(currentUser?.companyId);

  // Fetch visitors from backend
  const fetchVisitors = async () => {
    if (!currentUser) {
      setVisitors([]);
      allVisitorsRef.current = [];
      setLoading(false);
      return;
    }

    if (currentCompanyRef.current !== currentUser.companyId) {
      setVisitors([]);
      allVisitorsRef.current = [];
      currentCompanyRef.current = currentUser.companyId;
    }
    const requestSeq = ++fetchSeqRef.current;
    try {
      let queryBranch = currentUser?.branch;
      if (['Super Admin', 'MD', 'Senior HR', 'SaaS Super Admin', 'Admin', 'Branch Admin', 'HR', 'Security', 'Receptionist'].includes(currentUser?.role)) {
        queryBranch = activeBranch === 'All Branches' ? null : activeBranch;
      }
      
      const fetchUrl = queryBranch && queryBranch !== 'All Branches' 
        ? `${API_URL}?branch=${encodeURIComponent(queryBranch)}` 
        : API_URL;
      
      const headers = getHeaders(false);
      
      const prebookingFetchUrl = queryBranch && queryBranch !== 'All Branches' 
        ? `${PREBOOKINGS_API_URL}?branch=${encodeURIComponent(queryBranch)}` 
        : PREBOOKINGS_API_URL;

      const invitationsFetchUrl = queryBranch && queryBranch !== 'All Branches' 
        ? `${rawBase}/api/invitations/list?branch=${encodeURIComponent(queryBranch)}` 
        : `${rawBase}/api/invitations/list`;

      console.log('Fetching visitors, pre-bookings, and invitations from API...');
      const [visitorsRes, preBookingsRes, invitationsRes] = await Promise.all([
        fetch(fetchUrl, { cache: 'no-store', headers }).catch(() => ({ ok: false })),
        fetch(prebookingFetchUrl, { cache: 'no-store', headers }).catch(() => ({ ok: false })),
        fetch(invitationsFetchUrl, { cache: 'no-store', headers }).catch(() => ({ ok: false }))
      ]);

      let visitorsData = [];
      let preBookingsData = [];
      let invitationsData = [];

      if (visitorsRes.ok) {
        const vJson = await visitorsRes.json();
        visitorsData = Array.isArray(vJson)
          ? vJson
          : Array.isArray(vJson?.visitors)
            ? vJson.visitors
            : Array.isArray(vJson?.data)
              ? vJson.data
              : [];
      }
      if (preBookingsRes.ok) {
        const pbJson = await preBookingsRes.json();
        preBookingsData = Array.isArray(pbJson)
          ? pbJson
          : Array.isArray(pbJson?.prebookings)
            ? pbJson.prebookings
            : Array.isArray(pbJson?.data)
              ? pbJson.data
              : [];
      }
      if (invitationsRes && invitationsRes.ok) {
        const invJson = await invitationsRes.json();
        invitationsData = Array.isArray(invJson)
          ? invJson
          : Array.isArray(invJson?.invitations)
            ? invJson.invitations
            : Array.isArray(invJson?.data)
              ? invJson.data
              : [];
      }

      const safePBData = Array.isArray(preBookingsData) ? preBookingsData : [];
      const safeVData = (Array.isArray(visitorsData) ? visitorsData : [])
        .filter(Boolean)
        .map(v => ({
          ...v,
          status: normalizeRecordStatus(v.status, v.approvalStatus)
        }));
      const safeInvData = Array.isArray(invitationsData) ? invitationsData : [];

      // Normalize pre-bookings to match visitor schema for the Dashboard UI
      const normalizedPreBookings = safePBData.map(pb => {
        if (!pb) return null;
        const normalizedStatus = normalizeRecordStatus(pb.status, pb.approvalStatus);

        return {
          ...pb,
          id: pb._id || pb.id,
          isPreBooking: true,
          visitType: 'PRE_BOOKING',
          registrationType: 'Pre-Booking',
          visitorName: pb.fullName || pb.visitorName || 'Visitor',
          purpose: pb.visitPurpose || pb.purpose || 'Visit',
          branch: pb.branchLocation || pb.branch || 'Head Office',
          hostName: pb.hostEmployee || pb.hostName || 'Staff',
          status: normalizedStatus
        };
      }).filter(Boolean);

      // Normalize active/pending pre-booking registration invitations
      const normalizedInvitations = safeInvData
        .filter(inv => inv && !inv.used && !inv.cancelled)
        .map(inv => ({
          ...inv,
          id: inv._id || inv.id,
          _id: inv._id || inv.id,
          isPreBooking: true,
          visitType: 'PRE_BOOKING',
          registrationType: 'Pre-Booking',
          visitorName: inv.visitorName || 'Valued Visitor',
          fullName: inv.visitorName || 'Valued Visitor',
          purpose: inv.purpose || 'Business Visit',
          visitPurpose: inv.purpose || 'Business Visit',
          branch: inv.branch || 'Head Office',
          branchLocation: inv.branch || 'Head Office',
          hostName: inv.hostEmployee || 'Pre-Booking Registration',
          hostEmployee: inv.hostEmployee || 'Pre-Booking Registration',
          visitDate: inv.visitDate || (inv.createdAt ? new Date(inv.createdAt).toISOString().split('T')[0] : new Date().toISOString().split('T')[0]),
          status: inv.status || 'Invitation Sent',
          isInvitation: true
        }));

      // Sort newest first before deduplication
      const allCombined = [...safeVData, ...normalizedPreBookings, ...normalizedInvitations].sort(
        (a, b) => new Date(b.visitDate || b.createdAt || b.date || 0) - new Date(a.visitDate || a.createdAt || a.date || 0)
      );

      // Deduplicate by unique Document ID and unique visitId/visitorId (preferring non-pending/latest state)
      const statusPriority = (item) => {
        const s = String(item?.status || '').toUpperCase();
        if (['EXITED', 'CHECKED OUT', 'CHECKED_OUT', 'COMPLETED'].includes(s)) return 4;
        if (['INSIDE', 'CHECKED IN', 'CHECKED_IN'].includes(s)) return 3;
        if (['APPROVED', 'REJECTED'].includes(s)) return 2;
        if (['PENDING', 'PENDING APPROVAL'].includes(s)) return 1;
        return 0;
      };

      const seenIds = new Set();
      const byVisitCode = new Map();
      const mergedData = [];

      for (const item of allCombined) {
        const idKey = String(item._id || item.id || '');
        if (idKey && seenIds.has(idKey)) continue;

        const visitCode = String(item.visitId || item.visitorId || '').trim().toUpperCase();
        if (visitCode && !item.isInvitation) {
          const existingIdx = byVisitCode.get(visitCode);
          if (existingIdx !== undefined) {
            if (statusPriority(item) > statusPriority(mergedData[existingIdx])) {
              mergedData[existingIdx] = item;
            }
            if (idKey) seenIds.add(idKey);
            continue;
          }
          byVisitCode.set(visitCode, mergedData.length);
        }

        if (idKey) seenIds.add(idKey);
        mergedData.push(item);
      }

      // Filter by host name ONLY for HR / Employee roles to enforce candidate visibility isolation
      let finalData = mergedData;
      const isHostRestrictedRole = ['HR', 'Employee'].includes(currentUser?.role);
      if (currentUser && isHostRestrictedRole) {
        const myName = String(
          currentUser.name || 
          currentUser.fullName || 
          currentUser.username || 
          currentUser.displayName || 
          ''
        ).toLowerCase().trim();

        if (myName) {
          finalData = mergedData.filter(v => {
            const hostLower = String(v.hostName || v.hostEmployee || v.host || '').toLowerCase().trim();
            return hostLower && (hostLower.includes(myName) || myName.includes(hostLower));
          });
        }
      }

      // Discard stale polling responses if a newer fetch or mutation occurred
      if (requestSeq < fetchSeqRef.current || requestSeq <= mutationSeqRef.current) {
        return;
      }

      if (allVisitorsRef.current.length > 0) {
        const existingIds = new Set(allVisitorsRef.current.map(v => v._id || v.id));
        const newVisitors = finalData.filter(v => !(existingIds.has(v._id || v.id)));
        
        newVisitors.forEach(nv => {
          if (activeBranch === 'All Branches' || (nv.branch && nv.branch.includes(activeBranch))) {
            const label = nv.isPreBooking ? 'Pre-Booking Alert' : 'Direct Visit Alert';
            addNotification(label, `${nv.visitorName} has been registered at ${nv.branch || 'Facility'}.`, 'info');
          }
        });
      }
      
      applyVisitorsState(finalData);
    } catch (err) {
      console.error('API connection error:', err);
      // Fallback to local storage if API is down
      const saved = localStorage.getItem('zmvms_visitors');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          applyVisitorsState(Array.isArray(parsed) ? parsed : []);
        } catch (e) {
          applyVisitorsState([]);
        }
      } else {
        applyVisitorsState([]);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!currentUser) {
      setVisitors([]);
      allVisitorsRef.current = [];
      setLoading(false);
      return;
    }

    fetchVisitors();
    
    // Auto-refresh data every 5 seconds so Admin dashboard updates in real-time
    const interval = setInterval(fetchVisitors, 5000);
    return () => clearInterval(interval);
  }, [activeBranch, currentUser]);

  const visitors = React.useMemo(() => {
    const safeAll = Array.isArray(allVisitors) ? allVisitors : [];
    // If 'All Branches' or no branch selected, return all visitors
    if (!activeBranch || activeBranch === 'All Branches') return safeAll;
    // Return visitors matching the active branch using robust normalization
    return safeAll.filter(v => {
      if (!v) return false;
      const b = v.branch || v.branchLocation;
      return isBranchMatch(b, activeBranch);
    });
  }, [allVisitors, activeBranch]);

  const addVisitor = async (visitorData) => {
    // Only Super Admin uses the activeBranch from dropdown or form.
    // Admin, Security, and MD are locked to their own branch.
    let userBranch = visitorData.branch;
    if (!userBranch) {
      userBranch = currentUser && !['Super Admin'].includes(currentUser.role) 
        ? currentUser.branch 
        : (activeBranch === 'All Branches' ? 'Head Office(KRISHNAGIRI)' : activeBranch);
    }
    
    const newVisitor = {
      ...visitorData,
      status: visitorData.status || 'Pending',
      branch: userBranch,
    };
    
    try {
      const response = await fetch(API_URL, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          ...(currentUser?.token && { 'Authorization': `Bearer ${currentUser.token}` })
        },
        body: JSON.stringify(newVisitor)
      });
      
      if (response.ok) {
        const savedVisitor = await response.json();
        setVisitors(prev => {
          const newList = [...prev, savedVisitor];
          allVisitorsRef.current = newList;
          return newList;
        });
        addNotification('Visitor Registered', `${savedVisitor.visitorName} has been pre-registered.`, 'success');
      } else {
        const errorData = await response.json();
        addNotification('Registration Failed', errorData.message || 'Server rejected the request', 'error');
      }
    } catch (err) {
      console.error(err);
      // Fallback for when backend is completely unreachable (NetworkError)
      const fallbackVisitor = { ...newVisitor, id: Date.now().toString() };
      setVisitors(prev => {
        const newList = [...prev, fallbackVisitor];
        allVisitorsRef.current = newList;
        return newList;
      });
      addNotification('Visitor Registered (Offline)', `${fallbackVisitor.visitorName} saved locally.`, 'warning');
    }
  };

  const updateVisitorStatus = async (id, newStatus, approvalData = {}) => {
    const visitor = allVisitorsRef.current.find(v => String(v._id || v.id) === String(id));
    const targetId = String(visitor?._id || visitor?.id || id);

    if (visitor?.isInvitation) {
      addNotification('Approval Failed', 'Visitor has not completed pre-booking registration yet.', 'error');
      return false;
    }

    if (inFlightStatusUpdatesRef.current.has(targetId)) {
      return false;
    }
    inFlightStatusUpdatesRef.current.add(targetId);

    try {
      // Check if this is a Pre-Booking and route to the correct API endpoint
      if (visitor?.isPreBooking) {
        let endpointUrl = '';
        if (newStatus === 'Approved') endpointUrl = `${PREBOOKINGS_API_URL}/${targetId}/approve`;
        else if (newStatus === 'Rejected') endpointUrl = `${PREBOOKINGS_API_URL}/${targetId}/reject`;
        
        if (endpointUrl) {
          const response = await fetch(endpointUrl, {
            method: 'PUT',
            headers: getHeaders(),
            body: JSON.stringify({
              approvedBy: approvalData.approvedBy,
              remarks: approvalData.remarks
            })
          });
          
          if (response.ok) {
            const updatedVisitor = await response.json();
            const rawData = updatedVisitor.data || updatedVisitor;
            const resolvedStatus = rawData.status === 'APPROVED' ? 'Approved' : (rawData.status === 'REJECTED' ? 'Rejected' : newStatus);
            const normalized = {
              ...(visitor || {}),
              ...rawData,
              id: rawData._id || targetId,
              isPreBooking: true,
              status: resolvedStatus,
              approvalStatus: rawData.status || (newStatus === 'Approved' ? 'APPROVED' : 'REJECTED'),
              visitorName: rawData.fullName || rawData.visitorName || visitor?.visitorName,
              purpose: rawData.visitPurpose || rawData.purpose || visitor?.purpose,
              branch: rawData.branchLocation || rawData.branch || visitor?.branch,
              hostName: rawData.hostEmployee || rawData.hostName || visitor?.hostName,
            };
            mutationSeqRef.current = ++fetchSeqRef.current;
            const visitCode = String(normalized.visitId || normalized.visitorId || '').trim().toUpperCase();
            applyVisitorsState(prev => prev.map(v => {
              const sameId = String(v._id || v.id) === String(id) || String(v._id || v.id) === targetId;
              const sameVisitCode = visitCode && !v.isInvitation && String(v.visitId || v.visitorId || '').trim().toUpperCase() === visitCode;
              return (sameId || sameVisitCode) ? normalized : v;
            }));
            addNotification(`Pre-Booking ${newStatus}`, `Access ${newStatus === 'Approved' ? 'granted' : 'denied'} for ${normalized.visitorName}`, newStatus === 'Approved' ? 'success' : 'error');
            fetchVisitors();
            return true;
          } else {
            const errData = await response.json().catch(() => ({}));
            if (response.status === 400 || response.status === 404) {
              // Resync stale state immediately when backend reports status mismatch or missing record
              mutationSeqRef.current = ++fetchSeqRef.current;
              await fetchVisitors();
            }
            addNotification('Approval Failed', errData.message || `Failed to ${newStatus.toLowerCase()} booking`, 'error');
            return false;
          }
        }
      }

      const updates = { 
        status: newStatus,
        remarks: approvalData.remarks,
        approvedBy: approvalData.approvedBy
      };

      const response = await fetch(`${API_URL}/${targetId}`, {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify(updates)
      });
      
      if (response.ok) {
        const updatedVisitor = await response.json();
        mutationSeqRef.current = ++fetchSeqRef.current;
        const visitCode = String(updatedVisitor.visitId || updatedVisitor.visitorId || '').trim().toUpperCase();
        applyVisitorsState(prev => prev.map(v => {
          const sameId = String(v._id || v.id) === String(id) || String(v._id || v.id) === targetId;
          const sameVisitCode = visitCode && !v.isInvitation && String(v.visitId || v.visitorId || '').trim().toUpperCase() === visitCode;
          return (sameId || sameVisitCode) ? updatedVisitor : v;
        }));
        if (newStatus === 'Approved') {
          addNotification('Visitor Approved', `Access granted for visitor ID: ${id}`, 'success');
        } else if (newStatus === 'Rejected') {
          addNotification('Visitor Rejected', `Access denied for visitor ID: ${id}`, 'error');
        }
        fetchVisitors();
        return true;
      } else {
        const errData = await response.json().catch(() => ({}));
        if (response.status === 400 || response.status === 404) {
          mutationSeqRef.current = ++fetchSeqRef.current;
          await fetchVisitors();
        }
        addNotification('Approval Failed', errData.message || 'Failed to update status', 'error');
        return false;
      }
    } catch (err) {
      console.error("Error updating visitor status:", err);
      addNotification('Error', 'Failed to connect to server', 'error');
      return false;
    } finally {
      inFlightStatusUpdatesRef.current.delete(targetId);
    }
  };

  const approveVisitor = async (id) => {
    return updateVisitorStatus(id, 'Approved');
  };

  const rejectVisitor = async (id, rejectionReason = 'Meeting Cancelled') => {
    return updateVisitorStatus(id, 'Rejected', { remarks: rejectionReason });
  };

  const updateVisitor = async (id, updates) => {
    try {
      const response = await fetch(`${API_URL}/${id}`, {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify(updates)
      });
      
      if (response.ok) {
        const updatedVisitor = await response.json();
        applyVisitorsState(prev => prev.map(v => String(v._id || v.id) === String(id) ? updatedVisitor : v));
        addNotification('Visitor Updated', 'visitor details updated successfully', 'success');
        return true;
      } else {
         throw new Error('API Update failed');
      }
    } catch (err) {
      console.error(err);
      addNotification('Update Failed', 'Failed to update visitor details', 'error');
      return false;
    }
  };

  const updateVisitorTracking = async (id, trackingData) => {
    try {
      const response = await fetch(`${API_URL}/${id}/zone`, {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify(trackingData)
      });
      
      if (response.ok) {
        const updatedVisitor = await response.json();
        applyVisitorsState(prev => prev.map(v => String(v._id || v.id) === String(id) ? updatedVisitor : v));
      } else {
         throw new Error('API Update failed');
      }
    } catch (err) {
      console.error(err);
      applyVisitorsState(prev => prev.map(v => String(v._id || v.id) === String(id) ? { ...v, ...trackingData } : v));
    }
    
    if (trackingData.status === 'Inside') {
      addNotification('Visitor Entered', `Visitor entered ${trackingData.currentZone}`, 'info');
    } else if (trackingData.status === 'Exited') {
      addNotification('Visitor Exited', `Visitor exited the premises`, 'info');
    }
  };

  const deleteVisitor = async (id, isPreBooking = false) => {
    try {
      const endpoint = isPreBooking 
        ? `${import.meta.env.VITE_API_URL || (window.location.hostname === 'localhost' ? 'http://localhost:5000' : 'https://zone-monitor.onrender.com')}/api/prebookings/${id}`
        : `${API_URL}/${id}`;

      const res = await fetch(endpoint, {
        method: 'DELETE',
        headers: getHeaders()
      });

      if (res.ok) {
        applyVisitorsState(prev => prev.filter(v => String(v._id || v.id) !== String(id) && String(v.visitorId) !== String(id)));
        return true;
      }
      return false;
    } catch (err) {
      console.error('Delete visitor error:', err);
      return false;
    }
  };

  // Keep local storage updated as a backup
  useEffect(() => {
    if (allVisitors) {
      localStorage.setItem('zmvms_visitors', JSON.stringify(allVisitors));
    }
  }, [allVisitors]);

  return (
    <VisitorContext.Provider value={{ visitors, allVisitors, addVisitor, deleteVisitor, updateVisitorStatus, approveVisitor, rejectVisitor, updateVisitorTracking, updateVisitor, refreshVisitors: fetchVisitors, loading, networkIp }}>
      {children}
    </VisitorContext.Provider>
  );
};

export const useVisitors = () => useContext(VisitorContext);
