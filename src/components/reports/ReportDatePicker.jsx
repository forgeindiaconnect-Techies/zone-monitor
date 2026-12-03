import React from 'react';
import DatePicker from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';
import { Calendar } from 'lucide-react';
import {
  formatDateToYMD,
  getLocalEndOfToday,
  isFutureDateString,
  parseReportDateInput,
} from '../../utils/dateUtils';

/**
 * Shared Report date picker backed by react-datepicker that dynamically restricts
 * selection and manual entry to today's date or past dates only.
 */
const ReportDatePicker = ({
  value,
  onChange,
  error,
  onError,
  className = '',
  placeholder = 'Select date (dd/mm/yyyy)',
}) => {
  const maxToday = getLocalEndOfToday();
  const selectedDate = value ? new Date(`${value}T00:00:00`) : null;
  const validSelectedDate =
    selectedDate && !isNaN(selectedDate.getTime()) ? selectedDate : null;

  const handleDateChange = (date) => {
    if (!date) {
      onError?.('');
      onChange('');
      return;
    }

    if (isNaN(date.getTime())) {
      onError?.('Please enter a valid date.');
      return;
    }

    if (isFutureDateString(date)) {
      onError?.('Future dates cannot be selected. Choose today or a past date.');
      return;
    }

    onError?.('');
    onChange(formatDateToYMD(date));
  };

  const handleRawChange = (e) => {
    const rawVal = e?.target?.value ?? '';
    if (!rawVal.trim()) {
      onError?.('');
      return;
    }

    const parsed = parseReportDateInput(rawVal);
    if (parsed && isFutureDateString(parsed)) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      onError?.('Future dates cannot be selected. Choose today or a past date.');
      if (e?.target) {
        e.target.value = validSelectedDate
          ? `${String(validSelectedDate.getDate()).padStart(2, '0')}/${String(validSelectedDate.getMonth() + 1).padStart(2, '0')}/${validSelectedDate.getFullYear()}`
          : '';
      }
    }
  };

  return (
    <div className="relative inline-flex items-center">
      <Calendar
        size={15}
        className="absolute left-3 text-gray-400 pointer-events-none z-10"
      />
      <DatePicker
        selected={validSelectedDate}
        onChange={handleDateChange}
        onChangeRaw={handleRawChange}
        maxDate={maxToday}
        filterDate={(d) => !isFutureDateString(d)}
        dateFormat="dd/MM/yyyy"
        placeholderText={placeholder}
        isClearable
        showMonthDropdown
        showYearDropdown
        dropdownMode="select"
        popperClassName="z-50"
        ariaLabelledBy="report-date-filter"
        className={`pl-9 pr-7 py-2 border rounded-lg text-sm text-gray-700 focus:outline-none focus:ring-2 bg-white w-[195px] ${
          error
            ? 'border-red-400 focus:ring-red-500 bg-red-50/40'
            : 'border-gray-200 focus:ring-[var(--color-brand-indigo)]'
        } ${className}`}
      />
    </div>
  );
};

export default ReportDatePicker;
