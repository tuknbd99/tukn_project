/* TUKNBD Admin Panel — Bangladesh date/time utilities. Extracted verbatim from the legacy core. */
function parseDateSafe(dateInput) {
    if (dateInput === null || dateInput === undefined) return null;
    if (dateInput === '') return null;
    
    try {
        // ✅ ১. Date object হলে
        if (dateInput instanceof Date) {
            return isNaN(dateInput.getTime()) ? null : dateInput;
        }
        
        // ✅ ২. Number হলে (Unix timestamp)
        if (typeof dateInput === 'number') {
            const d = new Date(dateInput);
            return isNaN(d.getTime()) ? null : d;
        }
        
        // ✅ ৩. String হলে
        let str = String(dateInput).trim();
        
        if (!str || str === 'null' || str === 'undefined' || str === 'NaN') {
            return null;
        }
        
        // ✅ Space → T (HTML5 date format)
        if (str.includes(' ') && !str.includes('T')) {
            str = str.replace(' ', 'T');
        }
        
        // ✅ Timezone info চেক
        const hasTimezone = 
            str.endsWith('Z') || 
            /[+-]\d{2}:?\d{2}$/.test(str);
        
        // ✅ ⚠️ গুরুত্বপূর্ণ পরিবর্তন:
        // Timezone না থাকলে UTC (Z) নয়, BD time (+06:00) ধরুন
        if (!hasTimezone) {
            if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(str)) {
                str += '+06:00';  // ✅ Z এর বদলে +06:00
            } else if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
                str += 'T00:00:00+06:00';  // ✅ Z এর বদলে +06:00
            }
        }
        
        const d = new Date(str);
        return isNaN(d.getTime()) ? null : d;
        
    } catch(e) {
        console.warn('⚠️ parseDateSafe error:', e);
        return null;
    }
}

    function getDatabaseTime() {
    // ✅ সরাসরি UTC (Z) ফরম্যাটে রিটার্ন করবে
    return new Date().toISOString();
}

// ✅ ব্যাকওয়ার্ড কম্প্যাটিবিলিটির জন্য (যেখানে এই ফাংশনগুলো কল করা আছে)
function getBangladeshTime() {
    return getDatabaseTime();
}

function getCurrentBangladeshTime() {
    return getDatabaseTime();
}

// ✅ Backward compatible aliases
function getBangladeshTime() {
    return getDatabaseTime();
}


function getCurrentBDDateTime() {
    const now = new Date();
    
    return {
        // 🌍 Database-এ save করার জন্য (BD time +06:00)
        utc: getDatabaseTime(),   // ⚠️ নাম utc কিন্তু এটা BD time
        iso: getDatabaseTime(),
        bd: getDatabaseTime(),    // ✅ আরও স্পষ্ট নাম
        
        // 📅 শুধু তারিখ (বাংলা: "১৪ অক্টোবর, ২০২৬")
        date: now.toLocaleDateString('bn-BD', {
            timeZone: 'Asia/Dhaka',
            year: 'numeric', 
            month: 'long', 
            day: 'numeric'
        }),
        
        // ⏰ শুধু সময় (বাংলা: "০২:৩০:০০ PM")
        time: now.toLocaleTimeString('bn-BD', {
            timeZone: 'Asia/Dhaka',
            hour: '2-digit', 
            minute: '2-digit', 
            second: '2-digit',
            hour12: true
        }),
        
        // 📆 তারিখ + সময় (বাংলা: "১৪ অক্টোবর, ২০২৬, ০২:৩০:০০ PM")
        full: now.toLocaleString('bn-BD', {
            timeZone: 'Asia/Dhaka',
            year: 'numeric', month: 'long', day: 'numeric',
            hour: '2-digit', minute: '2-digit', second: '2-digit',
            hour12: true
        }),
        
        // 🔢 সংখ্যা format (বাংলা: "১৪/১০/২০২৬")
        numeric: now.toLocaleDateString('bn-BD', {
            timeZone: 'Asia/Dhaka',
            day: '2-digit', month: '2-digit', year: 'numeric'
        }),
        
        // 📋 সংক্ষিপ্ত (বাংলা: "১৪ অক্টো, ০২:৩০ PM")
        short: now.toLocaleString('bn-BD', {
            timeZone: 'Asia/Dhaka',
            day: 'numeric', month: 'short',
            hour: '2-digit', minute: '2-digit',
            hour12: true
        }),
        
        // 🕐 24-hour format (English: "14:30:45")
        time24: now.toLocaleTimeString('en-GB', {
            timeZone: 'Asia/Dhaka',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
        }),
        
        // 📅 ISO date only (YYYY-MM-DD for filters)
        dateISO: now.toLocaleDateString('en-CA', {
            timeZone: 'Asia/Dhaka',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        })
    };
}


// ─────────────────────────────────────────────────────────────────
// ✅ CONSTANTS (মাসের নাম)
// ─────────────────────────────────────────────────────────────────
const BANGLA_MONTHS = [
    'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল',
    'মে', 'জুন', 'জুলাই', 'আগস্ট',
    'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'
];

const BANGLA_MONTHS_SHORT = [
    'জানু', 'ফেব্রু', 'মার্চ', 'এপ্রিল',
    'মে', 'জুন', 'জুলাই', 'আগস্ট',
    'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'
];
    const ENGLISH_MONTHS = [
    'january', 'february', 'march', 'april',
    'may', 'june', 'july', 'august',
    'september', 'october', 'november', 'december'
];

const ENGLISH_MONTHS_SHORT = [
    'jan', 'feb', 'mar', 'apr', 'may', 'jun',
    'jul', 'aug', 'sep', 'oct', 'nov', 'dec'
];


    /**
 * ✅ BD Date parts বের করুন (বাংলাদেশ সময়সহ)
 */
function getBDDateParts(isoString) {
    if (!isoString) return null;
    
    // ✅ নতুন লজিক: ডেটের শেষে Z বা টাইমজোন না থাকলে সেটি UTC হিসেবে ধরে নিন
    let safeString = String(isoString);
    if (!safeString.endsWith('Z') && !safeString.includes('+')) {
        safeString = safeString.replace(' ', 'T') + 'Z';
    }
    
    // ✅ এখন new Date() সঠিকভাবে UTC ডেটকে ধরতে পারবে
    const date = new Date(safeString);
    if (isNaN(date.getTime())) return null;
    
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Dhaka',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true
    }).formatToParts(date);
    
    const get = (type) => parts.find(p => p.type === type)?.value || '';
    
    const monthIndex = parseInt(get('month')) - 1;
    
    let hour = get('hour');
    if (hour === '24') hour = '12';
    
    return {
        day: get('day'),
        month: get('month'),
        year: get('year'),
        monthName: BANGLA_MONTHS[monthIndex],
        monthShort: BANGLA_MONTHS_SHORT[monthIndex],
        hour: hour,
        minute: get('minute'),
        second: get('second'),
        dayPeriod: get('dayPeriod'),
        monthIndex: monthIndex
    };
}


/**
 * ✅ ১. তারিখ — দীর্ঘ (উদাহরণ: "14 অক্টোবর, 2026")
 */
function formatDateBD(isoString) {
    const p = getBDDateParts(isoString);
    if (!p) return '-';
    
    const toBanglaNumber = (str) => {
        const banglaDigits = {'0':'০','1':'১','2':'২','3':'৩','4':'৪','5':'৫','6':'৬','7':'৭','8':'৮','9':'৯'};
        return String(str).replace(/\d/g, d => banglaDigits[d]);
    };
    
    return `${toBanglaNumber(p.day)} ${p.monthName}, ${toBanglaNumber(p.year)}`;
}

/**
 * ✅ ২. তারিখ — সংখ্যা format (উদাহরণ: "14/10/2026")
 */
function formatDateNumericBD(isoString) {
    const p = getBDDateParts(isoString);
    if (!p) return '-';
    
    return `${p.day}/${p.month}/${p.year}`;
}

/**
 * ✅ ৩. তারিখ — 2-digit year (উদাহরণ: "14/10/26")
 */
function formatDateShortNumericBD(isoString) {
    const p = getBDDateParts(isoString);
    if (!p) return '-';
    
    const shortYear = p.year.slice(-2);
    return `${p.day}/${p.month}/${shortYear}`;
}

/**
 * ✅ ৪. সময় — সেকেন্ড সহ (উদাহরণ: "02:30:45 PM")
 */
function formatTimeBD(isoString) {
    const p = getBDDateParts(isoString);
    if (!p) return '-';
    
    return `${p.hour}:${p.minute}:${p.second} ${p.dayPeriod}`;
}

/**
 * ✅ ৫. সময় — সেকেন্ড ছাড়া (উদাহরণ: "02:30 PM")
 */
function formatTimeShortBD(isoString) {
    const p = getBDDateParts(isoString);
    if (!p) return '-';
    
    return `${p.hour}:${p.minute} ${p.dayPeriod}`;
}

/**
 * ✅ ৬. তারিখ + সময় — স্ট্যান্ডার্ড (উদাহরণ: "14 অক্টোবর, 2026 # 02:30 PM")
 */
function formatDateTimeBD(isoString) {
    if (!isoString) return '-';
    
    // ✅ নতুন লজিক: ডেটের শেষে Z বা টাইমজোন না থাকলে সেটি UTC হিসেবে ধরে নিন
    let safeString = String(isoString);
    if (!safeString.endsWith('Z') && !safeString.includes('+')) {
        // স্পেস থাকলে T দিয়ে রিপ্লেস করে Z যোগ করা হচ্ছে
        safeString = safeString.replace(' ', 'T') + 'Z';
    }
    
    const date = new Date(safeString);
    if (isNaN(date.getTime())) return '-';
    
    // ✅ ব্রাউজারের নিজস্ব ফরম্যাটার ব্যবহার করে বাংলাদেশ সময়ে দেখানো
    return date.toLocaleString('bn-BD', {
        timeZone: 'Asia/Dhaka',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
    });
}

/**
 * ✅ ৭. তারিখ + সময় — সম্পূর্ণ (সেকেন্ড সহ) (উদাহরণ: "14 অক্টোবর, 2026 # 02:30:45 PM")
 */
function formatDateTimeFullBD(isoString) {
    const p = getBDDateParts(isoString);
    if (!p) return '-';
    
    return `${p.day} ${p.monthName}, ${p.year} # ${p.hour}:${p.minute}:${p.second} ${p.dayPeriod}`;
}

/**
 * ✅ ৮. তারিখ + সময় — সংক্ষিপ্ত (উদাহরণ: "14 অক্টো # 02:30 PM")
 */
function formatShortBD(isoString, includeYear = false) {
    const p = getBDDateParts(isoString);
    if (!p) return '-';
    
    const datePart = includeYear 
        ? `${p.day} ${p.monthShort} ${p.year}`
        : `${p.day} ${p.monthShort}`;
    
    return `${datePart} # ${p.hour}:${p.minute} ${p.dayPeriod}`;
}

/**
 * ✅ ৯. তারিখ + সময় — সংখ্যা format (উদাহরণ: "14/10/2026 # 02:30 PM")
 */
function formatDateTimeNumericBD(isoString) {
    const p = getBDDateParts(isoString);
    if (!p) return '-';
    
    return `${p.day}/${p.month}/${p.year} # ${p.hour}:${p.minute} ${p.dayPeriod}`;
}

/**
 * ✅ ১০. তারিখ + সময় — 2-digit year (উদাহরণ: "14 অক্টো 26 # 02:30 PM")
 */
function formatShortYearBD(isoString) {
    const p = getBDDateParts(isoString);
    if (!p) return '-';
    
    const shortYear = p.year.slice(-2);
    return `${p.day} ${p.monthShort} ${shortYear} # ${p.hour}:${p.minute} ${p.dayPeriod}`;
}

// ─────────────────────────────────────────────────────────────────
// UNIVERSAL FORMATTER - সব কাজের জন্য একটি function
// ─────────────────────────────────────────────────────────────────

/**
 * ✅ Universal Date Formatter
 * সব format এক জায়গায়
 * 
 * @param {string} isoString — DB-এর UTC time
 * @param {string} format — নিচের যেকোনো একটি:
 *   'date'          → ১৪ অক্টোবর, ২০২৬
 *   'date-numeric'  → ১৪/১০/২০২৬
 *   'date-short'    → ১৪/১০/২৬
 *   'time'          → ০২:৩০:৪৫ PM
 *   'time-short'    → ০২:৩০ PM
 *   'datetime'      → ১৪ অক্টোবর, ২০২৬, ০২:৩০ PM (ডিফল্ট)
 *   'full'          → ১৪ অক্টোবর, ২০২৬, ০২:৩০:৪৫ PM
 *   'short'         → ১৪ অক্টো, ০২:৩০ PM
 *   'short-year'    → ১৪ অক্টো ২০২৬, ০২:৩০ PM
 *   'short-2digit'  → ১৪ অক্টো ২৬, ০২:৩০ PM
 *   'numeric'       → ১৪/১০/২০২৬, ০২:৩০ PM
 * 
 * @returns {string}
 */
function formatBDTime(isoString, format = 'datetime') {
    if (!isoString) return '-';
    
    switch (format) {
        case 'date':           return formatDateBD(isoString);
        case 'date-numeric':   return formatDateNumericBD(isoString);
        case 'date-short':     return formatDateShortNumericBD(isoString);
        case 'time':           return formatTimeBD(isoString);
        case 'time-short':     return formatTimeShortBD(isoString);
        case 'datetime':       return formatDateTimeBD(isoString);
        case 'full':           return formatDateTimeFullBD(isoString);
        case 'short':          return formatShortBD(isoString, false);
        case 'short-year':     return formatShortBD(isoString, true);
        case 'short-2digit':   return formatShortYearBD(isoString);
        case 'numeric':        return formatDateTimeNumericBD(isoString);
            
        default:               return formatDateTimeBD(isoString);
    }
}


// ─────────────────────────────────────────────────────────────────
// 🌅 GREETING — সময় অনুযায়ী শুভেচ্ছা
// ─────────────────────────────────────────────────────────────────

/**
 * ✅ বর্তমান বাংলাদেশ সময় অনুযায়ী শুভেচ্ছা
 * 
 * @returns {string} "সুপ্রভাত!" | "শুভ অপরাহ্ন!" | "শুভ সন্ধ্যা!"
 */
function getGreeting() {
    const now = new Date();
    
    // ✅ Bangladesh hour (0-23)
    const bdHour = parseInt(now.toLocaleString('en-US', {
        timeZone: 'Asia/Dhaka',
        hour: '2-digit',
        hour12: false
    }));
    
    if (bdHour < 12) return 'সুপ্রভাত!';
    if (bdHour < 18) return 'শুভ অপরাহ্ন!';
    return 'শুভ সন্ধ্যা!';
}


// ─────────────────────────────────────────────────────────────────
// 🔔 DIGITAL CLOCK — প্রতি সেকেন্ডে আপডেট
// ─────────────────────────────────────────────────────────────────

/**
 * ✅ ডিজিটাল ক্লক আপডেট (প্রতি সেকেন্ডে কল করুন)
 * 
 * @param {string} elementId — clock element এর id (ডিফল্ট: 'digitalClock')
 */
function updateDigitalClock(elementId = 'digitalClock') {
    const clockEl = document.getElementById(elementId);
    if (!clockEl) return;
    
    const now = new Date();
    
    // ✅ Bangladesh time string
    const bdTimeString = now.toLocaleString('en-US', {
        timeZone: 'Asia/Dhaka',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true
    });
    
    clockEl.textContent = bdTimeString;
}


// ─────────────────────────────────────────────────────────────────
// ⏳ RELATIVE TIME — "৫ মিনিট আগে", "২ ঘন্টা আগে"
// ─────────────────────────────────────────────────────────────────

/**
 * ✅ Relative Time — কতক্ষণ আগে
 * উদাহরণ: "এইমাত্র", "৫ মিনিট আগে", "২ ঘন্টা আগে", "৩ দিন আগে"
 * 
 * @param {string} isoString
 * @returns {string}
 */
function formatRelativeTimeBD(isoString) {
    const date = parseDateSafe(isoString);
    if (!date) return '-';
    
    try {
        const now = new Date();
        const diffMs = now - date;
        const diffSec = Math.floor(diffMs / 1000);
        const diffMin = Math.floor(diffSec / 60);
        const diffHour = Math.floor(diffMin / 60);
        const diffDay = Math.floor(diffHour / 24);
        const diffMonth = Math.floor(diffDay / 30);
        const diffYear = Math.floor(diffDay / 365);
        
        if (diffSec < 60) return 'এইমাত্র';
        if (diffMin < 60) return `${diffMin} মিনিট আগে`;
        if (diffHour < 24) return `${diffHour} ঘন্টা আগে`;
        if (diffDay < 30) return `${diffDay} দিন আগে`;
        if (diffMonth < 12) return `${diffMonth} মাস আগে`;
        return `${diffYear} বছর আগে`;
        
    } catch(e) { 
        return '-'; 
    }
}


// ─────────────────────────────────────────────────────────────────
// 📅 FUNC 5: getBangladeshDateRange() — Filter Date Range
// ✅ সঠিকভাবে Bangladesh time zone handle করে
// ✅ Statement, Report, Filter-এ ব্যবহারের জন্য
// ✅ Start: "2026-10-14T00:00:00+06:00"
// ✅ End:   "2026-10-14T23:59:59+06:00"
// ─────────────────────────────────────────────────────────────────

function getBangladeshDateRange(fromDate, toDate) {
    return {
        from: fromDate ? `${fromDate}T00:00:00+06:00` : null,
        to: toDate ? `${toDate}T23:59:59+06:00` : null
    };
}

// ─────────────────────────────────────────────────────────────────
// 📅 FUNC 5b: getDateRangeForQuery() — Supabase Query-র জন্য
// ✅ UTC ISO strings (Supabase TIMESTAMPTZ-এর সাথে compatible)
// ✅ বাংলাদেশ time কে UTC-তে convert করে
// ─────────────────────────────────────────────────────────────────

function getDateRangeForQuery(fromDate, toDate) {
    const result = { from: null, to: null };
    
    // ✅ Start date: BD 00:00 → UTC 18:00 (আগের দিন)
    if (fromDate) {
        const fromBD = new Date(`${fromDate}T00:00:00+06:00`);
        result.from = fromBD.toISOString();
    }
    
    // ✅ End date: BD 23:59:59 → UTC 17:59:59 (একই দিন)
    if (toDate) {
        const toBD = new Date(`${toDate}T23:59:59+06:00`);
        result.to = toBD.toISOString();
    }
    
    return result;
}

// ─────────────────────────────────────────────────────────────────
// 📅 FUNC 5c: getCurrentMonthRangeBD() — চলতি মাসের range
// ✅ Monthly Report-এর জন্য
// ✅ Start: "2026-10-01"
// ✅ End:   "2026-10-31"
// ─────────────────────────────────────────────────────────────────

function getCurrentMonthRangeBD() {
    const now = new Date();
    
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dhaka',
        year: 'numeric',
        month: '2-digit'
    }).formatToParts(now);
    
    const get = (type) => parts.find(p => p.type === type)?.value || '00';
    const year = get('year');
    const month = get('month');
    
    // ✅ মাসের প্রথম দিন
    const firstDay = `${year}-${month}-01`;
    
    // ✅ মাসের শেষ দিন
    const yearNum = parseInt(year);
    const monthNum = parseInt(month);
    const nextMonth = monthNum === 12 ? 1 : monthNum + 1;
    const nextYear = monthNum === 12 ? yearNum + 1 : yearNum;
    const lastDayDate = new Date(nextYear, nextMonth - 1, 0);
    const lastDay = `${year}-${month}-${String(lastDayDate.getDate()).padStart(2, '0')}`;
    
    return {
        from: firstDay,
        to: lastDay,
        monthName: now.toLocaleDateString('bn-BD', {
            timeZone: 'Asia/Dhaka',
            year: 'numeric',
            month: 'long'
        })
    };
}

// ─────────────────────────────────────────────────────────────────
// 📅 FUNC 5d: getYearRangeBD() — চলতি বছরের range
// ✅ Yearly Report-এর জন্য
// ✅ Start: "2026-01-01"
// ✅ End:   "2026-12-31"
// ─────────────────────────────────────────────────────────────────

function getYearRangeBD() {
    const now = new Date();
    
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dhaka',
        year: 'numeric'
    }).formatToParts(now);
    
    const year = parts.find(p => p.type === 'year')?.value || '2026';
    
    return {
        from: `${year}-01-01`,
        to: `${year}-12-31`,
        year: year
    };
}

// ─────────────────────────────────────────────────────────────────
// 📅 FUNC 5e: isDateInRange() — তারিখ range-এ আছে কিনা চেক
// ✅ Validation, filter-এ ব্যবহারের জন্য
// ─────────────────────────────────────────────────────────────────

function isDateInRange(dateStr, fromDate, toDate) {
    if (!dateStr) return false;
    
    try {
        const date = parseDateSafe(dateStr);
        if (!date) return false;
        
        const dateTime = date.getTime();
        
        // ✅ From date check (BD 00:00)
        if (fromDate) {
            const from = parseDateSafe(`${fromDate}T00:00:00+06:00`);
            if (from && dateTime < from.getTime()) return false;
        }
        
        // ✅ To date check (BD 23:59:59)
        if (toDate) {
            const to = parseDateSafe(`${toDate}T23:59:59+06:00`);
            if (to && dateTime > to.getTime()) return false;
        }
        
        return true;
        
    } catch(e) {
        console.warn('⚠️ isDateInRange error:', e);
        return false;
    }
}


function getTodayBD() {
    const now = new Date();
    
    // ✅ en-CA format সরাসরি "YYYY-MM-DD" দেয়
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dhaka',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(now);
    
    const get = (type) => parts.find(p => p.type === type)?.value || '00';
    
    return `${get('year')}-${get('month')}-${get('day')}`;
}

// ─────────────────────────────────────────────────────────────────
// ⏰ FUNC 4b: getCurrentBDTime24() — বর্তমান সময় (24h format)
// ✅ Format: "18:31:22"
// ✅ সময় input, timer-এ ব্যবহারের জন্য
// ─────────────────────────────────────────────────────────────────

function getCurrentBDTime24() {
    const now = new Date();
    
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Dhaka',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
    }).formatToParts(now);
    
    const get = (type) => parts.find(p => p.type === type)?.value || '00';
    
    let hour = get('hour');
    if (hour === '24') hour = '00'; // Edge case
    
    return `${hour}:${get('minute')}:${get('second')}`;
}

// ─────────────────────────────────────────────────────────────────
// 📅 FUNC 4c: getTodayBanglaBD() — আজকের তারিখ বাংলায়
// ✅ Format: "১৪ অক্টোবর, ২০২৬"
// ✅ Display, header-এ ব্যবহারের জন্য
// ─────────────────────────────────────────────────────────────────

function getTodayBanglaBD() {
    const now = new Date();
    
    return now.toLocaleDateString('bn-BD', {
        timeZone: 'Asia/Dhaka',
        year: 'numeric',
        month: 'long',
        day: 'numeric'
    });
}

// ─────────────────────────────────────────────────────────────────
// 📅 FUNC 4d: getCurrentBDMonth() — বর্তমান মাস (YYYY-MM)
// ✅ Format: "2026-10"
// ✅ <input type="month">-এ ব্যবহারের জন্য
// ─────────────────────────────────────────────────────────────────

function getCurrentBDMonth() {
    const now = new Date();
    
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dhaka',
        year: 'numeric',
        month: '2-digit'
    }).formatToParts(now);
    
    const get = (type) => parts.find(p => p.type === type)?.value || '00';
    
    return `${get('year')}-${get('month')}`;
}

// ─────────────────────────────────────────────────────────────────
// 📅 FUNC 4e: getYesterdayBD() — গতকালের বাংলাদেশ তারিখ
// ✅ Format: "2026-10-13"
// ✅ Report filter-এ ব্যবহারের জন্য
// ─────────────────────────────────────────────────────────────────

function getYesterdayBD() {
    const now = new Date();
    const yesterday = new Date(now.getTime() - (24 * 60 * 60 * 1000));
    
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dhaka',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(yesterday);
    
    const get = (type) => parts.find(p => p.type === type)?.value || '00';
    
    return `${get('year')}-${get('month')}-${get('day')}`;
}

// ─────────────────────────────────────────────────────────────────
// 📅 FUNC 4f: getFirstDayOfMonthBD() — চলতি মাসের প্রথম দিন
// ✅ Format: "2026-10-01"
// ✅ মাসিক রিপোর্টের জন্য
// ─────────────────────────────────────────────────────────────────

function getFirstDayOfMonthBD() {
    const now = new Date();
    
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dhaka',
        year: 'numeric',
        month: '2-digit'
    }).formatToParts(now);
    
    const get = (type) => parts.find(p => p.type === type)?.value || '00';
    
    return `${get('year')}-${get('month')}-01`;
}

// ─────────────────────────────────────────────────────────────────
// 📅 FUNC 4g: getLastDayOfMonthBD() — চলতি মাসের শেষ দিন
// ✅ Format: "2026-10-31"
// ✅ মাসিক রিপোর্টের জন্য
// ─────────────────────────────────────────────────────────────────

function getLastDayOfMonthBD() {
    const now = new Date();
    
    // ✅ পরবর্তী মাসের ০ তারিখ = এই মাসের শেষ দিন
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Dhaka',
        year: 'numeric',
        month: '2-digit'
    }).formatToParts(now);
    
    const year = parseInt(parts.find(p => p.type === 'year')?.value || '2026');
    const month = parseInt(parts.find(p => p.type === 'month')?.value || '01');
    
    // পরবর্তী মাস
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;
    
    // পরবর্তী মাসের ০ তারিখ
    const lastDay = new Date(nextYear, nextMonth - 1, 0);
    const day = String(lastDay.getDate()).padStart(2, '0');
    
    return `${year}-${String(month).padStart(2, '0')}-${day}`;
}


// ─────────────────────────────────────────────────────────────────
// 🌐 GLOBAL EXPOSE — সব function globally available
// ─────────────────────────────────────────────────────────────────

// 🔧 Core
window.parseDateSafe = parseDateSafe;

// 📅 DB Save
window.getDatabaseTime = getDatabaseTime;
window.getBangladeshTime = getBangladeshTime;
window.getCurrentBangladeshTime = getCurrentBangladeshTime;

// ⏰ Current Time
window.getCurrentBDDateTime = getCurrentBDDateTime;

// 📅 Date Formatters
window.formatDateBD = formatDateBD;
window.formatDateNumericBD = formatDateNumericBD;
window.formatDateShortNumericBD = formatDateShortNumericBD;

// ⏰ Time Formatters
window.formatTimeBD = formatTimeBD;
window.formatTimeShortBD = formatTimeShortBD;

// 📆 DateTime Formatters
window.formatDateTimeBD = formatDateTimeBD;
window.formatDateTimeFullBD = formatDateTimeFullBD;
window.formatShortBD = formatShortBD;
window.formatDateTimeNumericBD = formatDateTimeNumericBD;
window.formatShortYearBD = formatShortYearBD;

// 🎯 Universal
window.formatBDTime = formatBDTime;

// 🌅 Greeting
window.getGreeting = getGreeting;

// 🔔 Digital Clock
window.updateDigitalClock = updateDigitalClock;

// ⏳ Relative Time
window.formatRelativeTimeBD = formatRelativeTimeBD;

// 📅 Date Range
window.getBangladeshDateRange = getBangladeshDateRange;
window.getTodayBD = getTodayBD;
window.getTodayBanglaBD = getTodayBanglaBD;
window.getCurrentBDTime24 = getCurrentBDTime24;
window.getCurrentBDMonth = getCurrentBDMonth;
window.getYesterdayBD = getYesterdayBD;
window.getFirstDayOfMonthBD = getFirstDayOfMonthBD;
window.getLastDayOfMonthBD = getLastDayOfMonthBD;
window.getCurrentMonthRangeBD = getCurrentMonthRangeBD;
window.getYearRangeBD = getYearRangeBD;
window.getDateRangeForQuery = getDateRangeForQuery;
window.isDateInRange = isDateInRange;

// ═══════════════════════════════════════════════════════════════════
// ✅ LOADED
// ═══════════════════════════════════════════════════════════════════
console.log('✅ Bangladesh Time System v4.0 loaded successfully!');
console.log('📋 Available functions:');
console.log('   • parseDateSafe()          - Safe date parser');
console.log('   • getDatabaseTime()        - BD time for DB save (+06:00)');
console.log('   • getCurrentBDDateTime()   - Current BD time object');
console.log('   • formatDateBD()           - 14 অক্টোবর, 2026');
console.log('   • formatDateTimeBD()       - 14 অক্টোবর, 2026 # 02:30 PM');
console.log('   • formatDateTimeFullBD()   - 14 অক্টোবর, 2026 # 02:30:45 PM');
console.log('   • formatShortBD()          - 14 অক্টো # 02:30 PM');
console.log('   • formatBDTime()           - Universal formatter');
console.log('   • getGreeting()            - সুপ্রভাত/শুভ অপরাহ্ন/শুভ সন্ধ্যা');
console.log('   • updateDigitalClock()     - Digital clock updater');
console.log('   • formatRelativeTimeBD()   - ৫ মিনিট আগে'); 
  
            