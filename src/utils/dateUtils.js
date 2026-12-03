export const formatDisplayTime = (timeVal) => {
  if (!timeVal || timeVal === '-' || timeVal === 'N/A') return 'N/A';
  
  // If it's a Date instance or ISO/Date string containing T, -, or /
  if (timeVal instanceof Date || (typeof timeVal === 'string' && (timeVal.includes('T') || timeVal.includes('-') || timeVal.includes('/')) && !isNaN(new Date(timeVal).getTime()))) {
    const d = new Date(timeVal);
    if (!isNaN(d.getTime())) {
      return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
    }
  }

  // If it's a string
  if (typeof timeVal === 'string') {
    const str = timeVal.trim();
    // Handle "HH:MM:SS AM/PM" or "HH:MM AM/PM" or "H:M am/pm"
    const match12 = str.match(/^(\d{1,2})[:.](\d{2})(?::\d{2})?\s*([a-zA-Z]{2})$/i);
    if (match12) {
      const h = match12[1].padStart(2, '0');
      const m = match12[2];
      const period = match12[3].toUpperCase();
      return `${h}:${m} ${period}`;
    }

    // Handle "HH:MM:SS" or "HH:MM" (24-hour format)
    const match24 = str.match(/^(\d{1,2})[:.](\d{2})(?::\d{2})?$/);
    if (match24) {
      let hours = parseInt(match24[1], 10);
      const minutes = match24[2];
      const period = hours >= 12 ? 'PM' : 'AM';
      hours = hours % 12 || 12;
      return `${String(hours).padStart(2, '0')}:${minutes} ${period}`;
    }

    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
    }

    return str;
  }

  return 'N/A';
};

export const formatDisplayDateTime = (dateVal) => {
  if (!dateVal || dateVal === '-' || dateVal === 'N/A') return 'N/A';
  const d = new Date(dateVal);
  if (isNaN(d.getTime())) return String(dateVal);
  const dateStr = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const timeStr = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
  return `${dateStr}, ${timeStr}`;
};

export const formatDisplayDate = (dateVal) => {
  if (!dateVal || dateVal === '-' || dateVal === 'N/A') return 'N/A';
  const d = new Date(dateVal);
  if (isNaN(d.getTime())) return String(dateVal);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const formatAppointmentDate = formatDisplayDate;
export const formatAppointmentTime = formatDisplayTime;
export const formatTimeTo12Hour = (timeVal) => {
  if (!timeVal) return '10:00 AM';
  return formatDisplayTime(timeVal);
};

/**
 * Formats a Date or date string into the user's local YYYY-MM-DD calendar date.
 */
export const formatDateToYMD = (dateVal) => {
  if (!dateVal) return '';
  if (typeof dateVal === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateVal.trim())) {
    return dateVal.trim();
  }
  const d = dateVal instanceof Date ? dateVal : new Date(dateVal);
  if (isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * Returns the user's current local calendar date in YYYY-MM-DD format
 * for <input type="date" max={...} /> and future-date validation.
 */
export const getLocalTodayDateString = () => formatDateToYMD(new Date());

/**
 * Returns a Date representing 23:59:59.999 of today in the user's local timezone
 * so today's date is always selectable while all future dates are disabled.
 */
export const getLocalEndOfToday = () => {
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  return end;
};

/**
 * Parses YYYY-MM-DD or DD/MM/YYYY text into a local Date at 00:00:00, or null if incomplete/invalid.
 */
export const parseReportDateInput = (rawText) => {
  if (!rawText || typeof rawText !== 'string') return null;
  const trimmed = rawText.trim();
  let y;
  let m;
  let d;

  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const dmyMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (isoMatch) {
    y = Number(isoMatch[1]);
    m = Number(isoMatch[2]);
    d = Number(isoMatch[3]);
  } else if (dmyMatch) {
    d = Number(dmyMatch[1]);
    m = Number(dmyMatch[2]);
    y = Number(dmyMatch[3]);
  } else {
    return null;
  }

  const parsed = new Date(y, m - 1, d, 0, 0, 0, 0);
  if (parsed.getFullYear() !== y || parsed.getMonth() + 1 !== m || parsed.getDate() !== d) {
    return null;
  }
  return parsed;
};

/**
 * Returns true when a YYYY-MM-DD date string or Date object is strictly after today's local date.
 */
export const isFutureDateString = (dateVal) => {
  if (!dateVal) return false;
  if (dateVal instanceof Date) {
    if (isNaN(dateVal.getTime())) return false;
    return formatDateToYMD(dateVal) > getLocalTodayDateString();
  }
  if (typeof dateVal !== 'string') return false;
  const trimmed = dateVal.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  return trimmed > getLocalTodayDateString();
};

